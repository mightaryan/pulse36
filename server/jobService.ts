import { COMPANY_REGISTRY, getLiveAtsRegistry } from './companyRegistry.ts';
import { getCrawlerSnapshot } from './crawler.ts';
import { buildJdSummary } from './jdSummarizer.ts';
import { canonicalizeApplyUrl, checkUrlStructure } from './linkScanner.ts';
import { scoreJobAgainstResume } from './resumeParser.ts';
import { fetchFromAdzuna } from './providers/adzuna.ts';
import { fetchFromJSearch } from './providers/jsearch.ts';
import { fetchFromSerpApi } from './providers/serpapi.ts';
import { THIRTY_SIX_HOURS_MS, TTL_HOURS, type ProviderResult, type RuntimeApiKeys } from './providers/types.ts';
import type {
  CompanyCategory,
  DepartmentId,
  JobPlatform,
  JobPosting,
  JobsResponse,
  RankedJob,
  ResumeProfile,
  SourceStatus,
} from './types.ts';

export interface QueryJobsInput {
  city: string;
  department: DepartmentId;
  platform: 'all' | JobPlatform;
  companyCategory: 'all' | CompanyCategory;
  includeRemote?: boolean;
  query: string;
  sortMode: 'oldest' | 'latest';
  resume?: ResumeProfile | null;
  keys: RuntimeApiKeys;
}

function dedupeJobs(jobs: JobPosting[]): { unique: JobPosting[]; dropped: number } {
  const bySignature = new Map<string, JobPosting>();
  const seenUrls = new Set<string>();
  let dropped = 0;

  for (const job of jobs) {
    const canonUrl = canonicalizeApplyUrl(job.applyUrl);
    const sig = `${job.company.toLowerCase().replace(/[^a-z0-9]/g, '')}::${job.title.toLowerCase().replace(/[^a-z0-9]/g, '')}::${job.city.toLowerCase()}`;

    if (seenUrls.has(canonUrl)) {
      dropped += 1;
      continue;
    }

    const existing = bySignature.get(sig);
    if (!existing) {
      bySignature.set(sig, job);
      seenUrls.add(canonUrl);
    } else {
      // Preserve earliest postedAt & strictest 36h expiry across duplicate sources
      const earliestPostedAt = Math.min(existing.postedAt, job.postedAt);
      existing.postedAt = earliestPostedAt;
      existing.expiresAt = earliestPostedAt + THIRTY_SIX_HOURS_MS;
      seenUrls.add(canonUrl);
      dropped += 1;
    }
  }
  return { unique: Array.from(bySignature.values()), dropped };
}

export async function buildSourceStatusList(keys: RuntimeApiKeys = {}): Promise<SourceStatus[]> {
  const hasJSearch = Boolean(keys.rapidApiKey?.trim());
  const hasSerpApi = Boolean(keys.serpApiKey?.trim());
  const hasAdzuna = Boolean(keys.adzunaAppId?.trim() && keys.adzunaAppKey?.trim());

  const customStats = await import('./customEngine.ts').then((m) => ({
    ...m.getCustomEngineStats(),
    bridgeConfigured: m.isNaukriGlassdoorBridgeConfigured(),
  }));
  const liveAtsCount = getLiveAtsRegistry().length;
  const sources: SourceStatus[] = [
    {
      id: 'ats-crawler',
      name: `Hourly Career Crawler (${liveAtsCount} Open Settled-Company ATS Portals)`,
      configured: true,
      kind: 'ats',
      note: 'Greenhouse, Lever, Ashby, SmartRecruiters & Workable direct career portals refreshed every hour',
    },
    {
      id: 'indian-portals',
      name: 'LinkedIn India · Shine.com (>40M Userbase Portals)',
      configured: true,
      kind: 'portal',
      note: 'City-by-city public job indexing across Pune, Delhi NCR, Hyderabad, Lucknow, Bengaluru, Mumbai & Chennai (settled companies, <=36h)',
    },
    {
      id: 'yc-hn',
      name: 'Y Combinator Startup Jobs',
      configured: true,
      kind: 'portal',
      note: 'Live YC startup openings with direct apply links (<=36h)',
    },
    {
      id: 'remote-portals',
      name: 'RemoteOK · WeWorkRemotely · Remotive · Himalayas · Jobicy · Arbeitnow',
      configured: true,
      kind: 'portal',
      note: 'Filtered strictly to popular & settled companies in our 800+ registry (<=36h)',
    },
    {
      id: 'custom-engine-feeds',
      name: `Pulse36 Custom Feed & Batch Engine (${customStats.customFeedCount} RSS/JSON Feeds · ${customStats.totalCustomImportedAccepted} Imported)`,
      configured: customStats.customFeedCount > 0 || customStats.totalCustomImportedAccepted > 0,
      kind: 'aggregator',
      note: 'Custom public RSS/Atom/JSON/Schema.org feeds + one-click CSV/JSON importer (JobSpy export compatible, <=36h)',
    },
    {
      id: 'naukri-glassdoor-indeed-bridge',
      name: 'Naukri · Glassdoor · Indeed Bridge (JSearch / SerpApi / Jooble / Careerjet)',
      configured: customStats.bridgeConfigured,
      kind: 'aggregator',
      note: 'Naukri/Glassdoor/Indeed block unauthenticated server scraping (403/private shell); connect JSearch, SerpApi, Jooble, Careerjet or use Batch Import',
    },
  ];

  if (hasJSearch) {
    sources.push({
      id: 'jsearch',
      name: 'JSearch (LinkedIn · Naukri · Glassdoor · Indeed)',
      configured: true,
      kind: 'aggregator',
      note: 'Live multi-platform aggregation active',
    });
  }
  if (hasSerpApi) {
    sources.push({
      id: 'serpapi',
      name: 'SerpApi Google Jobs',
      configured: true,
      kind: 'aggregator',
      note: 'Live Google Jobs aggregation active',
    });
  }
  if (hasAdzuna) {
    sources.push({
      id: 'adzuna',
      name: 'Adzuna India',
      configured: true,
      kind: 'aggregator',
      note: 'Live Adzuna India aggregation active',
    });
  }

  return sources;
}

export async function queryFreshJobs(input: QueryJobsInput): Promise<JobsResponse> {
  const now = Date.now();
  const { keys } = input;
  const includeRemote = input.includeRemote !== false;

  const hasJSearch = Boolean(keys.rapidApiKey?.trim());
  const hasSerpApi = Boolean(keys.serpApiKey?.trim());
  const hasAdzuna = Boolean(keys.adzunaAppId?.trim() && keys.adzunaAppKey?.trim());

  const crawlSnap = await getCrawlerSnapshot();

  const extraTasks: Array<Promise<ProviderResult>> = [];
  if (hasJSearch) {
    extraTasks.push(
      fetchFromJSearch({ city: input.city === 'All India' ? 'India' : input.city, query: input.query, now }, keys.rapidApiKey!)
    );
  }
  if (hasSerpApi) {
    extraTasks.push(
      fetchFromSerpApi({ city: input.city === 'All India' ? 'India' : input.city, query: input.query, now }, keys.serpApiKey!)
    );
  }
  if (hasAdzuna) {
    extraTasks.push(
      fetchFromAdzuna(
        { city: input.city === 'All India' ? 'India' : input.city, query: input.query, now },
        keys.adzunaAppId!,
        keys.adzunaAppKey!
      )
    );
  }

  const extraResults = await Promise.all(extraTasks);
  const allRawJobs: JobPosting[] = [...crawlSnap.jobs, ...extraResults.flatMap((r) => r.jobs)];
  let expiredPurged = crawlSnap.expiredPurged + extraResults.reduce((acc, r) => acc + r.expiredSkipped, 0);
  let scamBlocked = crawlSnap.scamBlocked + extraResults.reduce((acc, r) => acc + r.scamBlocked, 0);

  const deduped = dedupeJobs(allRawJobs);
  const freshOnly: JobPosting[] = [];
  for (const job of deduped.unique) {
    if (now >= job.expiresAt || now - job.postedAt > THIRTY_SIX_HOURS_MS) {
      expiredPurged += 1;
      continue;
    }
    if (!checkUrlStructure(job.applyUrl).isDirectPost) {
      scamBlocked += 1;
      continue;
    }
    freshOnly.push(job);
  }

  const qLower = input.query.trim().toLowerCase();
  const filtered = freshOnly.filter((job) => {
    if (input.city !== 'All India') {
      if (input.city === 'Remote (India)') {
        if (job.city !== 'Remote (India)') return false;
      } else {
        const isLocal = job.city === input.city;
        const isOpenRemote = includeRemote && job.city === 'Remote (India)';
        if (!isLocal && !isOpenRemote) return false;
      }
    }
    if (input.department !== 'all' && job.department !== input.department) return false;
    if (input.platform !== 'all' && job.platform !== input.platform) return false;
    if (input.companyCategory !== 'all' && job.companyCategory !== input.companyCategory) return false;
    if (qLower) {
      const hay = `${job.title} ${job.company} ${job.skills.join(' ')} ${job.description}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  // Prioritize exact city-local roles before Remote (India) roles when a specific city is chosen
  const sorted = [...filtered].sort((a, b) => {
    if (input.city !== 'All India' && input.city !== 'Remote (India)') {
      const aLocal = a.city === input.city ? 0 : 1;
      const bLocal = b.city === input.city ? 0 : 1;
      if (aLocal !== bLocal) return aLocal - bLocal;
    }
    return input.sortMode === 'oldest' ? a.postedAt - b.postedAt : b.postedAt - a.postedAt;
  });

  let ranked: RankedJob[] = sorted.map((job, idx) => {
    const { cleanedDescription, jdSummary } = buildJdSummary(
      job.title,
      job.company,
      job.description,
      job.skills
    );
    const enrichedJob: JobPosting = {
      ...job,
      description: cleanedDescription,
      jdSummary,
    };

    if (!input.resume) {
      return { ...enrichedJob, queueIndex: idx + 1 };
    }
    const score = scoreJobAgainstResume(enrichedJob, input.resume);
    return {
      ...enrichedJob,
      queueIndex: idx + 1,
      matchScore: score.matchScore,
      matchedSkills: score.matchedSkills,
      matchedTitleReason: score.matchedTitleReason,
    };
  });

  if (input.resume) {
    const matching = ranked.filter((j) => (j.matchScore ?? 0) >= 22);
    const orderedMatches =
      input.sortMode === 'oldest'
        ? matching
        : [...matching].sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0));

    ranked = orderedMatches.map((job, idx) => ({
      ...job,
      queueIndex: idx + 1,
    }));
  }

  const liveAtsCount = getLiveAtsRegistry().length;
  const sources = await buildSourceStatusList(keys);

  return {
    now,
    windowHours: TTL_HOURS,
    city: input.city,
    department: input.department,
    companyCategory: input.companyCategory,
    sortMode: input.sortMode,
    jobs: ranked,
    crawler: {
      ...crawlSnap.crawler,
      duplicatesRemoved: crawlSnap.crawler.duplicatesRemoved + deduped.dropped,
    },
    stats: {
      totalActive: ranked.length,
      expiredPurged,
      scamBlocked,
      liveCount: ranked.length,
      liveAtsBoards: liveAtsCount,
      directoryCount: COMPANY_REGISTRY.length,
    },
    sources,
  };
}
