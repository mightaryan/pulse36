import { getLiveAtsRegistry } from './companyRegistry.ts';
import { canonicalizeApplyUrl, scanLiveApplyUrl } from './linkScanner.ts';
import { fetchSingleCareerBoard } from './providers/atsFeeds.ts';
import { fetchFromIndianJobPortals } from './providers/indianPortalsCrawler.ts';
import { fetchAllOpenPortals } from './providers/portalCrawler.ts';
import { THIRTY_SIX_HOURS_MS } from './providers/types.ts';
import type { CrawlerStatus, JobPosting } from './types.ts';

export const CRAWL_INTERVAL_MS = 60 * 60 * 1000; // Hourly crawler

const jobStore = new Map<string, JobPosting>();

let state: CrawlerStatus = {
  intervalMinutes: 60,
  lastCrawlAt: 0,
  nextCrawlAt: Date.now() + CRAWL_INTERVAL_MS,
  cycleCount: 0,
  boardsIndexed: 0,
  linksScanned: 0,
  deadLinksBlocked: 0,
  duplicatesRemoved: 0,
};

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

  // Dedupe & expiry pre-filter before link scanning
  const toScan: JobPosting[] = [];
  for (const job of candidates) {
    if (now >= job.expiresAt || now - job.postedAt > THIRTY_SIX_HOURS_MS) {
      expiredPurgedTotal += 1;
      continue;
    }

    const canonUrl = canonicalizeApplyUrl(job.applyUrl);
    const sig = buildDedupeSignature(job);

    if (existingUrlSet.has(canonUrl) && !jobStore.has(job.id)) {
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

  // Scan apply URLs concurrently in batches of 12
  const scanBatchSize = 12;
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

export async function runCrawlCycle(): Promise<void> {
  if (activeCrawlPromise) return activeCrawlPromise;

  activeCrawlPromise = (async () => {
    const now = Date.now();
    try {
      purgeExpired(now);

      const allBoards = getLiveAtsRegistry();
      const batchSize = 20;
      const incoming: JobPosting[] = [];

      // Crawl open portals, Indian job portals (Shine + LinkedIn) & custom engines alongside ATS boards
      const portalPromise = fetchAllOpenPortals(now);
      const indianPortalsPromise = fetchFromIndianJobPortals(now);
      const customEnginesPromise = import('./customEngine.ts').then((m) => m.runCustomEngines(now));

      for (let i = 0; i < allBoards.length; i += batchSize) {
        const chunk = allBoards.slice(i, i + batchSize);
        const results = await Promise.all(chunk.map((b) => fetchSingleCareerBoard(b, now)));
        for (const r of results) {
          incoming.push(...r.jobs);
          scamBlockedTotal += r.scamBlocked;
          expiredPurgedTotal += r.expiredSkipped;
        }
      }

      const [portalRes, indianRes, customRes] = await Promise.all([
        portalPromise,
        indianPortalsPromise,
        customEnginesPromise,
      ]);
      for (const r of [portalRes, indianRes, customRes]) {
        incoming.push(...r.jobs);
        scamBlockedTotal += r.scamBlocked;
        expiredPurgedTotal += r.expiredSkipped;
      }

      await ingestJobs(incoming, now);

      state = {
        ...state,
        lastCrawlAt: now,
        nextCrawlAt: now + CRAWL_INTERVAL_MS,
        cycleCount: state.cycleCount + 1,
        boardsIndexed: allBoards.length,
      };
      initialized = true;
    } finally {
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
  void runCrawlCycle();
  const timer = setInterval(() => {
    void runCrawlCycle();
  }, CRAWL_INTERVAL_MS);
  timer.unref();
}

export async function getCrawlerSnapshot(): Promise<{
  jobs: JobPosting[];
  crawler: CrawlerStatus;
  expiredPurged: number;
  scamBlocked: number;
}> {
  if (!initialized) {
    await runCrawlCycle();
  }
  const now = Date.now();
  purgeExpired(now);

  return {
    jobs: Array.from(jobStore.values()),
    crawler: { ...state },
    expiredPurged: expiredPurgedTotal,
    scamBlocked: scamBlockedTotal,
  };
}
