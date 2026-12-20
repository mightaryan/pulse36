import { getQueryCityName, matchIndianCity } from '../cities.ts';
import { classifyCompanyCategory } from '../companyRegistry.ts';
import { classifyDepartment, extractSkillsFromText } from '../departments.ts';
import { verifyJobAuthenticity } from '../scamGuard.ts';
import type { JobPlatform, JobPosting } from '../types.ts';
import { THIRTY_SIX_HOURS_MS, type ProviderFetchParams, type ProviderResult } from './types.ts';

function parseRelativePostedTime(text: string | undefined, now: number): number | null {
  if (!text) return null;
  const lower = text.toLowerCase().trim();
  if (lower.includes('just posted') || lower.includes('today')) {
    return now - 20 * 60 * 1000;
  }
  if (lower.includes('1 day ago') || lower.includes('yesterday')) {
    return now - 26 * 60 * 60 * 1000;
  }
  const minMatch = lower.match(/(\d+)\s*(?:minute|min)s?\s*ago/);
  if (minMatch) {
    return now - Number(minMatch[1]) * 60 * 1000;
  }
  const hrMatch = lower.match(/(\d+)\s*(?:hour|hr)s?\s*ago/);
  if (hrMatch) {
    const hours = Number(hrMatch[1]);
    if (hours > 36) return null;
    return now - hours * 60 * 60 * 1000;
  }
  return null;
}

function normalizePlatform(via: string | undefined): JobPlatform {
  const lower = (via || '').toLowerCase();
  if (lower.includes('linkedin')) return 'LinkedIn';
  if (lower.includes('naukri')) return 'Naukri';
  if (lower.includes('glassdoor')) return 'Glassdoor';
  if (lower.includes('indeed')) return 'Indeed';
  return 'Direct ATS';
}

export async function fetchFromSerpApi(
  params: ProviderFetchParams,
  apiKey: string
): Promise<ProviderResult> {
  const cityQuery = getQueryCityName(params.city);
  const url = new URL('https://serpapi.com/search.json');
  url.searchParams.set('engine', 'google_jobs');
  url.searchParams.set('q', params.query?.trim() || 'jobs');
  url.searchParams.set('location', `${cityQuery}, India`);
  url.searchParams.set('hl', 'en');
  url.searchParams.set('gl', 'in');
  url.searchParams.set('chips', 'date_posted:3days');
  url.searchParams.set('api_key', apiKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      return { jobs: [], scamBlocked: 0, expiredSkipped: 0, error: `SerpApi HTTP ${res.status}` };
    }
    const payload = (await res.json()) as {
      jobs_results?: Array<{
        job_id?: string;
        title?: string;
        company_name?: string;
        location?: string;
        via?: string;
        description?: string;
        detected_extensions?: { posted_at?: string; schedule_type?: string; salary?: string };
        apply_options?: Array<{ title?: string; link?: string }>;
      }>;
    };

    const rows = Array.isArray(payload.jobs_results) ? payload.jobs_results : [];
    const jobs: JobPosting[] = [];
    let scamBlocked = 0;
    let expiredSkipped = 0;

    for (const row of rows) {
      const postedAt = parseRelativePostedTime(row.detected_extensions?.posted_at, params.now);
      if (!postedAt || params.now - postedAt > THIRTY_SIX_HOURS_MS) {
        expiredSkipped += 1;
        continue;
      }

      const title = (row.title || '').trim();
      const company = (row.company_name || '').trim();
      const description = (row.description || '').trim();
      const applyUrl = row.apply_options?.[0]?.link?.trim() || '';
      const platform = normalizePlatform(row.via || row.apply_options?.[0]?.title);
      const rawLocation = (row.location || `${params.city}, India`).trim();
      const matchedCity = matchIndianCity(rawLocation) || params.city;

      const authenticity = verifyJobAuthenticity({
        title,
        company,
        description,
        applyUrl,
        platform,
      });

      if (!authenticity.verified) {
        scamBlocked += 1;
        continue;
      }

      jobs.push({
        id: `serpapi:${row.job_id || `${company}-${title}-${postedAt}`}`,
        title,
        company,
        companyCategory: classifyCompanyCategory(company),
        city: matchedCity,
        rawLocation,
        department: classifyDepartment(title, description),
        platform,
        applyUrl,
        description,
        salary: row.detected_extensions?.salary,
        employmentType: row.detected_extensions?.schedule_type || 'Full-time',
        postedAt,
        expiresAt: postedAt + THIRTY_SIX_HOURS_MS,
        sourceKind: 'live-api',
        authenticity,
        skills: extractSkillsFromText(`${title}\n${description}`),
      });
    }

    return { jobs, scamBlocked, expiredSkipped };
  } catch (err) {
    return {
      jobs: [],
      scamBlocked: 0,
      expiredSkipped: 0,
      error: err instanceof Error ? err.message : 'SerpApi fetch failed',
    };
  } finally {
    clearTimeout(timer);
  }
}
