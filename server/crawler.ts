import { getLiveAtsRegistry } from './companyRegistry.ts';
import { runCustomEngines } from './customEngine.ts';
import { canonicalizeApplyUrl, scanLiveApplyUrl } from './linkScanner.ts';
import { fetchFromAdzuna } from './providers/adzuna.ts';
import { fetchSingleCareerBoard } from './providers/atsFeeds.ts';
import { fetchFromIndianJobPortals } from './providers/indianPortalsCrawler.ts';
import { fetchFromJSearch } from './providers/jsearch.ts';
import { fetchAllOpenPortals } from './providers/portalCrawler.ts';
import { fetchFromSerpApi, fetchSerpApiLinkedIn, fetchSerpApiNaukriAndGlassdoor } from './providers/serpapi.ts';
import { THIRTY_SIX_HOURS_MS, type ProviderResult, type RuntimeApiKeys } from './providers/types.ts';
import type { CrawlerStatus, JobPosting } from './types.ts';

export const CRAWL_INTERVAL_MS = 4 * 60 * 60 * 1000; // Every 4 hours crawler
const PURGE_SWEEP_MS = 60 * 1000; // Purge >36h jobs continuously every 60s

const jobStore = new Map<string, JobPosting>();
let getRuntimeApiKeys: () => RuntimeApiKeys = () => ({});

export function configureCrawlerKeyProvider(fn: () => RuntimeApiKeys): void {
  getRuntimeApiKeys = fn;
}

let state: CrawlerStatus = {
  intervalMinutes: 240,
  lastCrawlAt: 0,
  nextCrawlAt: Date.now() + CRAWL_INTERVAL_MS,
  cycleCount: 0,
  boardsIndexed: 0,
  linksScanned: 0,
  deadLinksBlocked: 0,
  duplicatesRemoved: 0,
  isCrawling: false,
};

const BACKUP_API_COOLDOWN_MS = 4 * 60 * 60 * 1000; // Poll backup SerpApi / JSearch / Adzuna every 4h to match cycle & protect quota
const BACKUP_HUBS = ['India', 'Bengaluru', 'Pune', 'Hyderabad', 'Delhi NCR', 'Mumbai'];
let lastBackupApiCrawlAt = 0;
let backupHubCursor = 0;

let expiredPurgedTotal = 0;
let scamBlockedTotal = 0;
let activeCrawlPromise: Promise<void> | null = null;
let initialized = false;

function buildDedupeSignature(job: JobPosting): string {
  const normTitle = job.title.toLowerCase().replace(/[^a-z0-9]/g, '');
  const normCompany = job.company.toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${normCompany}::${normTitle}::${job.city.toLowerCase()}`;
}

async function ingestJobs(candidates: JobPosting[], now: number): Promise<void> {
  const existingUrlSet = new Set<string>();
  const existingSigMap = new Map<string, string>();
  for (const [id, j] of jobStore.entries()) {
    existingUrlSet.add(canonicalizeApplyUrl(j.applyUrl));
    existingSigMap.set(buildDedupeSignature(j), id);
  }

  // Dedupe & strict 36h expiry lock before link scanning (never extend original post timestamp)
  const toScan: JobPosting[] = [];
  for (const job of candidates) {
    const lockedExpiresAt = Math.min(job.expiresAt, job.postedAt + THIRTY_SIX_HOURS_MS);
    if (now >= lockedExpiresAt || now - job.postedAt > THIRTY_SIX_HOURS_MS) {
      expiredPurgedTotal += 1;
      continue;
    }
    job.expiresAt = lockedExpiresAt;

    const existingById = jobStore.get(job.id);
    if (existingById) {
      // Never extend expiresAt on re-crawl; keep earliest original postedAt
      const originalPostedAt = Math.min(existingById.postedAt, job.postedAt);
      const originalExpiresAt = originalPostedAt + THIRTY_SIX_HOURS_MS;
      if (now >= originalExpiresAt || now - originalPostedAt > THIRTY_SIX_HOURS_MS) {
        jobStore.delete(job.id);
        expiredPurgedTotal += 1;
      } else {
        existingById.postedAt = originalPostedAt;
        existingById.expiresAt = originalExpiresAt;
      }
      continue;
    }

    const canonUrl = canonicalizeApplyUrl(job.applyUrl);
    const sig = buildDedupeSignature(job);

    if (existingUrlSet.has(canonUrl)) {
      state.duplicatesRemoved += 1;
      continue;
    }

    const dupId = existingSigMap.get(sig);
    if (dupId && dupId !== job.id) {
      state.duplicatesRemoved += 1;
      continue;
    }

    existingUrlSet.add(canonUrl);
    existingSigMap.set(sig, job.id);
    toScan.push(job);
  }

  // Scan apply URLs concurrently in batches of 24
  const scanBatchSize = 24;
  for (let i = 0; i < toScan.length; i += scanBatchSize) {
    const chunk = toScan.slice(i, i + scanBatchSize);
    await Promise.all(
      chunk.map(async (job) => {
        state.linksScanned += 1;
        const linkScan = await scanLiveApplyUrl(job.applyUrl);
        if (!linkScan.validFormat || !linkScan.reachable) {
          state.deadLinksBlocked += 1;
          scamBlockedTotal += 1;
          return;
        }
        job.authenticity.linkVerified = linkScan.isDirectPost && linkScan.reachable;
        job.authenticity.linkStatus = linkScan.httpStatus;
        jobStore.set(job.id, job);
      })
    );
  }
}

function purgeExpired(now: number): void {
  for (const [id, job] of jobStore.entries()) {
    if (now >= job.expiresAt || now - job.postedAt > THIRTY_SIX_HOURS_MS) {
      jobStore.delete(id);
      expiredPurgedTotal += 1;
    }
  }
}

export async function runCrawlCycle(forceBackupRefresh = false): Promise<void> {
  if (activeCrawlPromise) return activeCrawlPromise;

  state = { ...state, isCrawling: true };
  activeCrawlPromise = (async () => {
    const now = Date.now();
    try {
      purgeExpired(now);

      const allBoards = getLiveAtsRegistry();
      const isVercel = Boolean(process.env.VERCEL);
      const batchSize = isVercel ? 115 : 45;
      const atsDeadlineAt = now + 6800;

      // Stream every wave incrementally so serverless deploys capture ALL engines cleanly before budget
      const portalPromise = fetchAllOpenPortals(now, async (r) => {
        scamBlockedTotal += r.scamBlocked;
        expiredPurgedTotal += r.expiredSkipped;
        if (r.jobs.length > 0) await ingestJobs(r.jobs, now);
      });

      const customEnginesPromise = runCustomEngines(now).then(async (r) => {
        scamBlockedTotal += r.scamBlocked;
        expiredPurgedTotal += r.expiredSkipped;
        if (r.jobs.length > 0) await ingestJobs(r.jobs, now);
      });

      const keys = getRuntimeApiKeys();
      const indianPortalsPromise = fetchFromIndianJobPortals(now, async (r) => {
        scamBlockedTotal += r.scamBlocked;
        expiredPurgedTotal += r.expiredSkipped;
        if (r.jobs.length > 0) await ingestJobs(r.jobs, now);
      }).then(async (fullRes) => {
        // Rescue LinkedIn via SerpApi if serverless AWS IP was rate-limited on direct LinkedIn SSR
        const liCount = fullRes.jobs.filter((j) => j.platform === 'LinkedIn').length;
        if (isVercel && liCount === 0 && keys.serpApiKey?.trim()) {
          const fallbackLi = await fetchSerpApiLinkedIn(now, keys.serpApiKey.trim());
          scamBlockedTotal += fallbackLi.scamBlocked;
          expiredPurgedTotal += fallbackLi.expiredSkipped;
          if (fallbackLi.jobs.length > 0) await ingestJobs(fallbackLi.jobs, now);
        }
      });

      const shouldPollBackup =
        forceBackupRefresh || lastBackupApiCrawlAt === 0 || now - lastBackupApiCrawlAt >= BACKUP_API_COOLDOWN_MS;
      const apiTasks: Array<Promise<void>> = [];
      if (shouldPollBackup) {
        const targetCity = BACKUP_HUBS[backupHubCursor % BACKUP_HUBS.length];
        backupHubCursor += 1;

        const streamApi = (p: Promise<ProviderResult>) =>
          p.then(async (r) => {
            scamBlockedTotal += r.scamBlocked;
            expiredPurgedTotal += r.expiredSkipped;
            if (r.jobs.length > 0) await ingestJobs(r.jobs, now);
          });

        if (keys.rapidApiKey?.trim()) {
          apiTasks.push(streamApi(fetchFromJSearch({ city: targetCity, query: '', now }, keys.rapidApiKey.trim())));
        }
        if (keys.serpApiKey?.trim()) {
          const sKey = keys.serpApiKey.trim();
          apiTasks.push(streamApi(fetchFromSerpApi({ city: targetCity, query: '', now }, sKey)));
          apiTasks.push(streamApi(fetchSerpApiNaukriAndGlassdoor(now, sKey)));
        }
        if (keys.adzunaAppId?.trim() && keys.adzunaAppKey?.trim()) {
          apiTasks.push(
            streamApi(fetchFromAdzuna({ city: targetCity, query: '', now }, keys.adzunaAppId.trim(), keys.adzunaAppKey.trim()))
          );
        }
        if (apiTasks.length > 0) {
          lastBackupApiCrawlAt = now;
        }
      }

      const apiPromise = Promise.all(apiTasks);

      const atsPromise = (async () => {
        for (let i = 0; i < allBoards.length; i += batchSize) {
          if (isVercel && i > 0 && Date.now() >= atsDeadlineAt) break;
          const chunk = allBoards.slice(i, i + batchSize);
          const results = await Promise.all(chunk.map((b) => fetchSingleCareerBoard(b, now)));
          const chunkJobs: JobPosting[] = [];
          for (const r of results) {
            chunkJobs.push(...r.jobs);
            scamBlockedTotal += r.scamBlocked;
            expiredPurgedTotal += r.expiredSkipped;
          }
          if (chunkJobs.length > 0) await ingestJobs(chunkJobs, now);
        }
      })();

      const allWaves = Promise.allSettled([portalPromise, customEnginesPromise, apiPromise, atsPromise, indianPortalsPromise]);
      if (isVercel) {
        // Seal cleanly inside ~7.8s on Vercel so Hobby 10s & Pro 30s functions never hang or timeout
        await Promise.race([
          allWaves,
          new Promise<void>((resolve) => setTimeout(resolve, 7800)),
        ]);
      } else {
        await allWaves;
      }

      state = {
        ...state,
        lastCrawlAt: now,
        nextCrawlAt: now + CRAWL_INTERVAL_MS,
        cycleCount: state.cycleCount + 1,
        boardsIndexed: allBoards.length,
        isCrawling: false,
      };
      initialized = true;
    } finally {
      state = { ...state, isCrawling: false };
      activeCrawlPromise = null;
    }
  })();

  return activeCrawlPromise;
}

export async function ingestCustomEngineJobs(candidates: JobPosting[], now = Date.now()): Promise<void> {
  purgeExpired(now);
  await ingestJobs(candidates, now);
}

export function startBackgroundCrawler(): void {
  if (process.env.VERCEL) return;
  void runCrawlCycle();
  const crawlTimer = setInterval(() => {
    void runCrawlCycle();
  }, CRAWL_INTERVAL_MS);
  crawlTimer.unref();

  // Continuously vanish >36h jobs from original post time every 60s
  const purgeTimer = setInterval(() => {
    purgeExpired(Date.now());
  }, PURGE_SWEEP_MS);
  purgeTimer.unref();
}

export async function getCrawlerSnapshot(): Promise<{
  jobs: JobPosting[];
  crawler: CrawlerStatus;
  expiredPurged: number;
  scamBlocked: number;
}> {
  const currentNow = Date.now();
  const needsFreshCrawl = !initialized || (process.env.VERCEL && currentNow - state.lastCrawlAt >= CRAWL_INTERVAL_MS);
  if (needsFreshCrawl) {
    const crawl = runCrawlCycle();
    // On Vercel serverless, wait up to 8.4s (crawl seals at 7.8s) so cold start never hits 10s Hobby timeout
    const waitMs = process.env.VERCEL ? 8400 : 2500;
    if (jobStore.size === 0 || process.env.VERCEL) {
      await Promise.race([
        crawl,
        new Promise<void>((resolve) => setTimeout(resolve, waitMs)),
      ]);
    }
  }
  const now = Date.now();
  purgeExpired(now);

  return {
    jobs: Array.from(jobStore.values()),
    crawler: { ...state, isCrawling: activeCrawlPromise !== null },
    expiredPurged: expiredPurgedTotal,
    scamBlocked: scamBlockedTotal,
  };
}
