import { getQueryCityName, matchIndianCity } from '../cities.ts';
import { classifyCompanyCategory } from '../companyRegistry.ts';
import { classifyDepartment, extractSkillsFromText } from '../departments.ts';
import { verifyJobAuthenticity } from '../scamGuard.ts';
import type { JobPlatform, JobPosting } from '../types.ts';
import { THIRTY_SIX_HOURS_MS, type ProviderFetchParams, type ProviderResult } from './types.ts';

function normalizePlatform(publisher: string | undefined): JobPlatform {
  const lower = (publisher || '').toLowerCase();
  if (lower.includes('linkedin')) return 'LinkedIn';
  if (lower.includes('naukri')) return 'Naukri';
  if (lower.includes('glassdoor')) return 'Glassdoor';
  if (lower.includes('indeed')) return 'Indeed';
  return 'Direct ATS';
}

export async function fetchFromJSearch(
  params: ProviderFetchParams,
  apiKey: string
): Promise<ProviderResult> {
  const cityQuery = getQueryCityName(params.city);
  const queryText = params.query?.trim()
    ? `${params.query.trim()} in ${cityQuery}, India`
    : `software engineer product analyst marketing in ${cityQuery}, India`;

  const url = new URL('https://jsearch.p.rapidapi.com/search');
  url.searchParams.set('query', queryText);
  url.searchParams.set('page', '1');
  url.searchParams.set('num_pages', '1');
  url.searchParams.set('date_posted', '3days');
  url.searchParams.set('country', 'in');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(url, {
      headers: {
        'X-RapidAPI-Key': apiKey,
        'X-RapidAPI-Host': 'jsearch.p.rapidapi.com',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { jobs: [], scamBlocked: 0, expiredSkipped: 0, error: `JSearch HTTP ${res.status}` };
    }
    const payload = (await res.json()) as { data?: Array<Record<string, unknown>> };
    const rows = Array.isArray(payload.data) ? payload.data : [];

    const jobs: JobPosting[] = [];
    let scamBlocked = 0;
    let expiredSkipped = 0;

    for (const row of rows) {
      const tsSec = Number(row.job_posted_at_timestamp || 0);
      const postedAt = tsSec > 0 ? tsSec * 1000 : Date.parse(String(row.job_posted_at_datetime_utc || ''));
      if (!Number.isFinite(postedAt) || params.now - postedAt > THIRTY_SIX_HOURS_MS || postedAt > params.now + 60_000) {
        expiredSkipped += 1;
        continue;
      }

      const title = String(row.job_title || '').trim();
      const company = String(row.employer_name || '').trim();
      const description = String(row.job_description || '').trim();
      const applyUrl = String(row.job_apply_link || row.job_google_link || '').trim();
      const platform = normalizePlatform(String(row.job_publisher || ''));
      const rawLocation = [row.job_city, row.job_state, row.job_country].filter(Boolean).join(', ');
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

      const minSal = row.job_min_salary ? String(row.job_min_salary) : '';
      const maxSal = row.job_max_salary ? String(row.job_max_salary) : '';
      const currency = String(row.job_salary_currency || 'INR');
      const salary = minSal && maxSal ? `${currency} ${minSal}–${maxSal}` : undefined;

      jobs.push({
        id: `jsearch:${String(row.job_id || `${company}-${title}-${postedAt}`)}`,
        title,
        company,
        companyCategory: classifyCompanyCategory(company),
        city: matchedCity,
        rawLocation: rawLocation || `${matchedCity}, India`,
        department: classifyDepartment(title, description),
        platform,
        applyUrl,
        description,
        salary,
        employmentType: String(row.job_employment_type || 'Full-time'),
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
      error: err instanceof Error ? err.message : 'JSearch fetch failed',
    };
  } finally {
    clearTimeout(timer);
  }
}
