import { getQueryCityName, matchIndianCity } from '../cities.ts';
import { COMPANY_REGISTRY, matchSettledCompany } from '../companyRegistry.ts';
import { classifyDepartment, extractSkillsFromText } from '../departments.ts';
import { checkUrlStructure } from '../linkScanner.ts';
import { verifyJobAuthenticity } from '../scamGuard.ts';
import type { CompanyDirectoryItem, JobPlatform, JobPosting } from '../types.ts';
import { THIRTY_SIX_HOURS_MS, type ProviderFetchParams, type ProviderResult } from './types.ts';

function stripDiacritics(input: string): string {
  return (input || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function parseRelativePostedTime(text: string | undefined, now: number): number | null {
  if (!text) return null;
  const lower = text.toLowerCase().trim();
  if (lower.includes('just posted') || lower.includes('just now') || lower.includes('today')) {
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
  const parsedMs = Date.parse(text);
  if (Number.isFinite(parsedMs) && parsedMs <= now + 60_000 && now - parsedMs <= THIRTY_SIX_HOURS_MS) {
    return parsedMs;
  }
  return null;
}

function normalizePlatform(label: string | undefined, url = ''): JobPlatform {
  const lower = `${label || ''} ${url}`.toLowerCase();
  if (lower.includes('naukri')) return 'Naukri';
  if (lower.includes('glassdoor')) return 'Glassdoor';
  if (lower.includes('indeed')) return 'Indeed';
  if (lower.includes('linkedin')) return 'LinkedIn';
  if (lower.includes('shine')) return 'Shine';
  return 'Direct ATS';
}

function selectBestApplyOption(
  via: string | undefined,
  options: Array<{ title?: string; link?: string }> | undefined
): { applyUrl: string; platform: JobPlatform } {
  const list = (options || []).filter((o) => o.link && checkUrlStructure(o.link.trim()).isDirectPost);
  const preferredOrder: JobPlatform[] = ['Naukri', 'Glassdoor', 'Indeed', 'LinkedIn', 'Shine'];

  for (const target of preferredOrder) {
    const hit = list.find((o) => normalizePlatform(o.title, o.link) === target);
    if (hit?.link) {
      return { applyUrl: hit.link.trim(), platform: target };
    }
  }

  if (list[0]?.link) {
    return {
      applyUrl: list[0].link.trim(),
      platform: normalizePlatform(via || list[0].title, list[0].link),
    };
  }

  const rawFirst = options?.[0]?.link?.trim() || '';
  return {
    applyUrl: rawFirst,
    platform: normalizePlatform(via || options?.[0]?.title, rawFirst),
  };
}

export async function fetchFromSerpApi(
  params: ProviderFetchParams,
  apiKey: string
): Promise<ProviderResult> {
  const cityQuery = getQueryCityName(params.city);
  const url = new URL('https://serpapi.com/search.json');
  url.searchParams.set('engine', 'google_jobs');
  url.searchParams.set(
    'q',
    params.query?.trim() ||
      'software engineer OR data analyst OR product manager OR finance OR marketing OR operations OR consultant'
  );
  url.searchParams.set('location', `${cityQuery}, India`);
  url.searchParams.set('hl', 'en');
  url.searchParams.set('gl', 'in');
  url.searchParams.set('chips', 'date_posted:today');
  url.searchParams.set('api_key', apiKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), process.env.VERCEL ? 5500 : 20000);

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
      const rawCompany = (row.company_name || '').trim();
      const settled = matchSettledCompany(rawCompany);
      if (!settled) continue;

      const description = (row.description || '').trim();
      const { applyUrl, platform } = selectBestApplyOption(row.via, row.apply_options);
      const rawLocation = stripDiacritics((row.location || `${params.city}, India`).trim());
      const fallbackCity = params.city === 'India' || params.city === 'All India' ? 'Remote (India)' : params.city;
      const matchedCity = matchIndianCity(rawLocation) || fallbackCity;

      const authenticity = verifyJobAuthenticity({
        title,
        company: settled.name,
        description,
        applyUrl,
        platform,
        companyDomain: settled.domain,
      });

      if (!authenticity.verified) {
        scamBlocked += 1;
        continue;
      }

      jobs.push({
        id: `serpapi:${row.job_id || `${settled.name}-${title}-${postedAt}`}`,
        title,
        company: settled.name,
        companyDomain: settled.domain,
        companyCategory: settled.category,
        careerPageUrl: settled.careerUrl,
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

const SLUG_EMPLOYER_ENTRIES: Array<{ slug: string; company: CompanyDirectoryItem }> = [];
{
  const seenSlugs = new Set<string>();
  const slugOverrides: Array<[string, string]> = [
    ['tcs', 'Tata Consultancy Services (TCS)'],
    ['tata-consultancy-services', 'Tata Consultancy Services (TCS)'],
    ['accenture-solutions', 'Accenture India'],
    ['accenture', 'Accenture India'],
    ['cognizant', 'Cognizant'],
    ['infosys', 'Infosys'],
    ['wipro', 'Wipro'],
    ['capgemini', 'Capgemini India'],
    ['hcltech', 'HCLTech'],
    ['hcl-technologies', 'HCLTech'],
    ['tech-mahindra', 'Tech Mahindra'],
    ['ltimindtree', 'LTIMindtree'],
    ['persistent-systems', 'Persistent Systems'],
    ['sonata-software', 'Sonata Software'],
    ['zensar-technologies', 'Zensar Technologies'],
    ['zensar', 'Zensar Technologies'],
    ['mphasis', 'Mphasis'],
    ['coforge', 'Coforge'],
    ['deloitte', 'Deloitte India'],
    ['kpmg', 'KPMG India'],
    ['pwc', 'PwC India'],
    ['qualcomm', 'Qualcomm India'],
    ['oracle', 'Oracle India'],
    ['ibm', 'IBM Consulting India'],
    ['amazon', 'Amazon India'],
    ['microsoft', 'Microsoft India'],
    ['flipkart', 'Flipkart'],
    ['genpact', 'Genpact'],
    ['ey', 'EY India'],
  ];
  for (const [slug, targetName] of slugOverrides) {
    const found = COMPANY_REGISTRY.find((c) => c.name === targetName);
    if (found && !seenSlugs.has(slug)) {
      seenSlugs.add(slug);
      SLUG_EMPLOYER_ENTRIES.push({ slug, company: found });
    }
  }
  for (const c of COMPANY_REGISTRY) {
    const base = c.name
      .toLowerCase()
      .replace(/\([^)]*\)/g, '')
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (base.length >= 5 && !seenSlugs.has(base)) {
      seenSlugs.add(base);
      SLUG_EMPLOYER_ENTRIES.push({ slug: base, company: c });
    }
  }
}

const NAUKRI_CITY_OR_EXP_BOUNDARY =
  '(?:bengaluru|bangalore|pune|hyderabad|chennai|mumbai|delhi|ncr|noida|gurgaon|gurugram|kolkata|ahmedabad|lucknow|kochi|jaipur|indore|chandigarh|bhubaneswar|coimbatore|all-areas|\\d+-to-\\d+)';

function parseNaukriOrganicResult(
  row: { title?: string; link?: string; snippet?: string; date?: string },
  now: number
): JobPosting | null {
  const applyUrl = (row.link || '').trim();
  if (!/naukri\.com\/job-listings?-/i.test(applyUrl) || !checkUrlStructure(applyUrl).isDirectPost) {
    return null;
  }

  const postedAt = parseRelativePostedTime(row.date, now);
  if (!postedAt || now - postedAt > THIRTY_SIX_HOURS_MS) return null;

  const rawTitle = stripDiacritics((row.title || '').replace(/\s*\.\.\.$/, '').trim());
  const snippet = stripDiacritics((row.snippet || '').trim());
  if (!rawTitle) return null;

  // 1. Try explicit "Opening in <Company>" / "at <Company>" or hyphenated title parts
  let settled: CompanyDirectoryItem | null = null;
  let cleanTitle = rawTitle;

  const openingMatch = rawTitle.match(/^(.+?)\s+(?:Opening|Hiring)\s+(?:in|at)\s+([a-z0-9 .&-]+?)(?:\s+\d+\s*to|\s*[-|]|$)/i);
  if (openingMatch) {
    const candidateComp = openingMatch[2].trim();
    settled = matchSettledCompany(candidateComp);
    if (settled) cleanTitle = openingMatch[1].trim();
  }

  const parts = rawTitle.split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
  if (!settled && parts.length >= 2) {
    for (let idx = parts.length - 1; idx >= 1; idx -= 1) {
      const candidate = parts[idx].replace(/\b\d+\s*to\s*\d+\s*years.*$/i, '').trim();
      if (!candidate || matchIndianCity(candidate)) continue;
      const m = matchSettledCompany(candidate);
      if (m) {
        settled = m;
        cleanTitle = parts[0];
        break;
      }
    }
  }

  // 2. Fallback: match employer slug strictly where it sits right before Naukri's -<city|exp> boundary
  if (!settled) {
    const slugLower = applyUrl.toLowerCase();
    for (const entry of SLUG_EMPLOYER_ENTRIES) {
      const rx = new RegExp(`-${entry.slug}(?:-(?:pvt-ltd|ltd|solutions-pvt-ltd|india|technologies|solutions))*-${NAUKRI_CITY_OR_EXP_BOUNDARY}\\b`, 'i');
      if (rx.test(slugLower)) {
        settled = entry.company;
        break;
      }
    }
    if (parts[0]) cleanTitle = parts[0];
  }

  if (!settled) return null;

  const matchedCity = matchIndianCity(`${rawTitle} ${snippet} ${applyUrl}`) || 'Remote (India)';
  const description = [
    `${cleanTitle} at ${settled.name} (${matchedCity}). Official Naukri.com job listing posted ${row.date || 'within 24 hours'}.`,
    snippet,
  ]
    .filter(Boolean)
    .join('\n\n');

  const authenticity = verifyJobAuthenticity({
    title: cleanTitle,
    company: settled.name,
    description,
    applyUrl,
    platform: 'Naukri',
    companyDomain: settled.domain,
  });
  if (!authenticity.verified) return null;

  return {
    id: `serp-naukri:${applyUrl}`,
    title: cleanTitle,
    company: settled.name,
    companyDomain: settled.domain,
    companyCategory: settled.category,
    careerPageUrl: settled.careerUrl,
    city: matchedCity,
    rawLocation: `${matchedCity}, India`,
    department: classifyDepartment(cleanTitle, description),
    platform: 'Naukri',
    applyUrl,
    description,
    employmentType: 'Full-time',
    postedAt,
    expiresAt: postedAt + THIRTY_SIX_HOURS_MS,
    sourceKind: 'live-api',
    authenticity,
    skills: extractSkillsFromText(`${cleanTitle}\n${description}`),
  };
}

function parseGlassdoorOrganicResult(
  row: { title?: string; link?: string; snippet?: string; date?: string },
  now: number
): JobPosting | null {
  const applyUrl = (row.link || '').trim();
  if (!/glassdoor\.(?:co\.in|com)\/job-listing\//i.test(applyUrl) || !checkUrlStructure(applyUrl).isDirectPost) {
    return null;
  }

  const postedAt = parseRelativePostedTime(row.date, now);
  if (!postedAt || now - postedAt > THIRTY_SIX_HOURS_MS) return null;

  const rawTitle = stripDiacritics((row.title || '').replace(/\s*\.\.\.$/, '').trim());
  const snippet = stripDiacritics((row.snippet || '').trim());
  if (!rawTitle) return null;

  let settled: CompanyDirectoryItem | null = null;
  let cleanTitle = rawTitle;
  let locHint = '';

  const hiringMatch = rawTitle.match(/^(.+?)\s+hiring\s+(.+?)(?:\s+Job\s+in\s+([^|\-]+))?(?:\s*[-|]\s*Glassdoor.*)?$/i);
  if (hiringMatch) {
    settled = matchSettledCompany(hiringMatch[1].trim());
    cleanTitle = hiringMatch[2].trim();
    locHint = hiringMatch[3]?.trim() || '';
  } else {
    const cleaned = rawTitle.replace(/\s*[-|]\s*Glassdoor.*$/i, '').trim();
    const parts = cleaned.split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      settled = matchSettledCompany(parts[0]);
      if (settled) {
        cleanTitle = parts.slice(1).join(' - ');
      } else {
        settled = matchSettledCompany(parts[parts.length - 1]);
        if (settled) cleanTitle = parts.slice(0, -1).join(' - ');
      }
    }
  }

  if (!settled) return null;

  const matchedCity = matchIndianCity(`${locHint} ${rawTitle} ${snippet}`) || 'Remote (India)';
  const description = [
    `${cleanTitle} at ${settled.name} (${matchedCity}). Official Glassdoor India job listing posted ${row.date || 'within 24 hours'}.`,
    snippet,
  ]
    .filter(Boolean)
    .join('\n\n');

  const authenticity = verifyJobAuthenticity({
    title: cleanTitle,
    company: settled.name,
    description,
    applyUrl,
    platform: 'Glassdoor',
    companyDomain: settled.domain,
  });
  if (!authenticity.verified) return null;

  return {
    id: `serp-glassdoor:${applyUrl}`,
    title: cleanTitle,
    company: settled.name,
    companyDomain: settled.domain,
    companyCategory: settled.category,
    careerPageUrl: settled.careerUrl,
    city: matchedCity,
    rawLocation: `${locHint || matchedCity}, India`,
    department: classifyDepartment(cleanTitle, description),
    platform: 'Glassdoor',
    applyUrl,
    description,
    employmentType: 'Full-time',
    postedAt,
    expiresAt: postedAt + THIRTY_SIX_HOURS_MS,
    sourceKind: 'live-api',
    authenticity,
    skills: extractSkillsFromText(`${cleanTitle}\n${description}`),
  };
}

/**
 * Serverless fallback when datacenter IPs (e.g. Vercel AWS) are rate-limited from reading LinkedIn SSR directly.
 */
export async function fetchSerpApiLinkedIn(now: number, apiKey: string): Promise<ProviderResult> {
  const u = new URL('https://serpapi.com/search.json');
  u.searchParams.set('engine', 'google');
  u.searchParams.set(
    'q',
    'site:in.linkedin.com/jobs/view (infosys OR tcs OR wipro OR accenture OR cognizant OR capgemini OR hcl OR ibm OR oracle OR deloitte OR amazon OR microsoft OR qualcomm OR zensar)'
  );
  u.searchParams.set('tbs', 'qdr:d');
  u.searchParams.set('num', '20');
  u.searchParams.set('gl', 'in');
  u.searchParams.set('hl', 'en');
  u.searchParams.set('api_key', apiKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), process.env.VERCEL ? 5000 : 14000);
  const jobs: JobPosting[] = [];
  let expiredSkipped = 0;
  let scamBlocked = 0;

  try {
    const res = await fetch(u, { signal: controller.signal });
    if (!res.ok) return { jobs, scamBlocked, expiredSkipped };
    const data = (await res.json()) as {
      organic_results?: Array<{ title?: string; link?: string; snippet?: string; date?: string }>;
    };

    for (const row of data.organic_results || []) {
      const applyUrl = (row.link || '').split('?')[0].trim();
      if (!/linkedin\.com\/jobs\/view\//i.test(applyUrl) || !checkUrlStructure(applyUrl).isDirectPost) continue;

      const postedAt = parseRelativePostedTime(row.date, now);
      if (!postedAt || now - postedAt > THIRTY_SIX_HOURS_MS) {
        expiredSkipped += 1;
        continue;
      }

      const rawTitle = stripDiacritics((row.title || '').replace(/\s*\|\s*LinkedIn.*$/i, '').trim());
      const snippet = stripDiacritics((row.snippet || '').trim());
      const m = rawTitle.match(/^(.+?)\s+hiring\s+(.+?)(?:\s+in\s+([^|\-]+))?$/i);
      if (!m) continue;

      const settled = matchSettledCompany(m[1].trim());
      if (!settled) continue;

      const cleanTitle = m[2].trim();
      const matchedCity = matchIndianCity(`${m[3] || ''} ${snippet}`) || 'Remote (India)';
      const description = `${cleanTitle} at ${settled.name} (${matchedCity}). Official LinkedIn India listing posted ${row.date || 'within 24 hours'}.\n\n${snippet}`;

      const authenticity = verifyJobAuthenticity({
        title: cleanTitle,
        company: settled.name,
        description,
        applyUrl,
        platform: 'LinkedIn',
        companyDomain: settled.domain,
      });
      if (!authenticity.verified) {
        scamBlocked += 1;
        continue;
      }

      jobs.push({
        id: `serp-li:${applyUrl}`,
        title: cleanTitle,
        company: settled.name,
        companyDomain: settled.domain,
        companyCategory: settled.category,
        careerPageUrl: settled.careerUrl,
        city: matchedCity,
        rawLocation: `${matchedCity}, India`,
        department: classifyDepartment(cleanTitle, description),
        platform: 'LinkedIn',
        applyUrl,
        description,
        employmentType: 'Full-time',
        postedAt,
        expiresAt: postedAt + THIRTY_SIX_HOURS_MS,
        sourceKind: 'live-api',
        authenticity,
        skills: extractSkillsFromText(`${cleanTitle}\n${description}`),
      });
    }
  } catch {
    // Non-fatal
  } finally {
    clearTimeout(timer);
  }

  return { jobs, scamBlocked, expiredSkipped };
}

/**
 * Queries SerpApi Google Search (tbs=qdr:d = past 24h) for direct Naukri.com and Glassdoor India
 * job postings from settled companies, bypassing direct-scrape 403/private API walls cleanly.
 */
export async function fetchSerpApiNaukriAndGlassdoor(now: number, apiKey: string): Promise<ProviderResult> {
  const queries = [
    {
      platform: 'Naukri' as const,
      q: 'site:naukri.com/job-listings (infosys OR tcs OR wipro OR accenture OR cognizant OR capgemini OR hcl OR ibm OR oracle OR deloitte OR amazon OR microsoft OR zensar OR tech mahindra OR ltimindtree OR persistent OR mphasis OR coforge OR genpact OR kpmg OR pwc)',
    },
    {
      platform: 'Glassdoor' as const,
      q: 'site:glassdoor.co.in/job-listing (infosys OR tcs OR wipro OR accenture OR cognizant OR capgemini OR hcl OR qualcomm OR amazon OR microsoft OR oracle OR deloitte OR kpmg OR ey OR pwc OR ibm OR cisco OR adobe OR walmart OR jpmorgan)',
    },
  ];

  const jobs: JobPosting[] = [];
  let expiredSkipped = 0;
  let scamBlocked = 0;

  await Promise.all(
    queries.map(async ({ platform, q }) => {
      const url = new URL('https://serpapi.com/search.json');
      url.searchParams.set('engine', 'google');
      url.searchParams.set('q', q);
      url.searchParams.set('tbs', 'qdr:d');
      url.searchParams.set('num', '30');
      url.searchParams.set('gl', 'in');
      url.searchParams.set('hl', 'en');
      url.searchParams.set('api_key', apiKey);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), process.env.VERCEL ? 5500 : 20000);
      try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) return;
        const data = (await res.json()) as {
          organic_results?: Array<{ title?: string; link?: string; snippet?: string; date?: string }>;
        };
        for (const row of data.organic_results || []) {
          const parsed =
            platform === 'Naukri'
              ? parseNaukriOrganicResult(row, now)
              : parseGlassdoorOrganicResult(row, now);
          if (parsed) {
            jobs.push(parsed);
          } else if (row.date && !parseRelativePostedTime(row.date, now)) {
            expiredSkipped += 1;
          }
        }
      } catch {
        // Non-fatal
      } finally {
        clearTimeout(timer);
      }
    })
  );

  return { jobs, scamBlocked, expiredSkipped };
}
