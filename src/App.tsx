import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Globe,
  LocateFixed,
  MapPin,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { Pulse24Logo } from './components/AbstractLogo';
import { CompaniesModal } from './components/CompaniesModal';
import { JobDetailDrawer } from './components/JobDetailDrawer';
import { JobPostcard } from './components/JobPostcard';
import { ResumeModal } from './components/ResumeModal';
import { ShareJobModal } from './components/ShareJobModal';
import { SourcesModal } from './components/SourcesModal';
import { SpotlightCarousel } from './components/SpotlightCarousel';
import {
  getClientFallbackMeta,
  isStaticHostResponse,
  locateClientNearestCity,
  queryClientFallbackJobs,
} from './utils/clientBrowserEngine';
import type {
  CompanyCategory,
  DepartmentId,
  DepartmentOption,
  IndianCity,
  JobPlatform,
  JobsResponse,
  RankedJob,
  ResumeProfile,
} from './types';

const PLATFORM_FILTERS: Array<{ id: 'all' | JobPlatform; label: string }> = [
  { id: 'all', label: 'All Platforms' },
  { id: 'LinkedIn', label: 'LinkedIn' },
  { id: 'Naukri', label: 'Naukri.com' },
  { id: 'Glassdoor', label: 'Glassdoor' },
  { id: 'Indeed', label: 'Indeed' },
  { id: 'Shine', label: 'Shine.com' },
  { id: 'Direct ATS', label: 'Direct ATS Career Pages' },
];

const COMPANY_CATEGORIES: Array<{ id: 'all' | CompanyCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'product', label: 'Product-Based' },
  { id: 'service', label: 'Service-Based' },
  { id: 'startup', label: 'Startups' },
];

const FALLBACK_CITIES: IndianCity[] = [
  { name: 'Pune', state: 'Maharashtra', lat: 18.5204, lon: 73.8567, tier: 'popular', aliases: [] },
  { name: 'Delhi NCR', state: 'Delhi / NCR', lat: 28.6139, lon: 77.209, tier: 'popular', aliases: [] },
  { name: 'Hyderabad', state: 'Telangana', lat: 17.385, lon: 78.4867, tier: 'popular', aliases: [] },
  { name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lon: 77.5946, tier: 'popular', aliases: [] },
  { name: 'Mumbai', state: 'Maharashtra', lat: 19.076, lon: 72.8777, tier: 'popular', aliases: [] },
  { name: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lon: 80.9462, tier: 'popular', aliases: [] },
  { name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lon: 80.2707, tier: 'popular', aliases: [] },
  { name: 'Remote (India)', state: 'Pan-India', lat: 20.5937, lon: 78.9629, tier: 'popular', aliases: [] },
];

const FALLBACK_DEPARTMENTS: DepartmentOption[] = [
  { id: 'all', label: 'All Departments', shortLabel: 'All' },
  { id: 'software-fullstack', label: 'Software & Full-Stack', shortLabel: 'Full-Stack' },
  { id: 'frontend-mobile', label: 'Frontend & Mobile Apps', shortLabel: 'Frontend & Mobile' },
  { id: 'backend-cloud', label: 'Backend, Cloud & DevOps', shortLabel: 'Backend & Cloud' },
  { id: 'data-ai', label: 'Data Science, AI & ML', shortLabel: 'AI & ML' },
  { id: 'analytics-bi', label: 'Data Engineering & BI', shortLabel: 'Data & BI' },
  { id: 'qa-security', label: 'QA, SDET & Cybersecurity', shortLabel: 'QA & Security' },
  { id: 'product', label: 'Product Management', shortLabel: 'Product' },
  { id: 'design', label: 'UI/UX & Product Design', shortLabel: 'UI/UX Design' },
  { id: 'marketing', label: 'Digital Marketing & Growth', shortLabel: 'Marketing' },
  { id: 'sales-bd', label: 'Sales, BD & Partnerships', shortLabel: 'Sales & BD' },
  { id: 'consulting-erp', label: 'Consulting & ERP (SAP/CRM)', shortLabel: 'Consulting & ERP' },
  { id: 'finance', label: 'Finance, Accounting & FP&A', shortLabel: 'Finance' },
  { id: 'operations', label: 'Operations, Supply Chain & PMO', shortLabel: 'Operations' },
  { id: 'hr-people', label: 'HR, Talent & People Ops', shortLabel: 'HR & Talent' },
  { id: 'support', label: 'Customer Success & Support', shortLabel: 'Support' },
];

const CLIENT_AUTO_SYNC_MS = 5 * 60 * 1000; // Automatically refreshes view from server memory every 5m while server crawls every 4h

export default function App() {
  const [cities, setCities] = useState<IndianCity[]>(FALLBACK_CITIES);
  const [departments, setDepartments] = useState<DepartmentOption[]>(FALLBACK_DEPARTMENTS);

  const [city, setCity] = useState<string>(() => localStorage.getItem('p36_city') || 'All India');
  const [department, setDepartment] = useState<DepartmentId>('all');
  const [platform, setPlatform] = useState<'all' | JobPlatform>('all');
  const [companyCategory, setCompanyCategory] = useState<'all' | CompanyCategory>('all');
  const [includeRemote, setIncludeRemote] = useState(true);
  const [query, setQuery] = useState('');
  const [sortMode, setSortMode] = useState<'oldest' | 'latest'>('oldest');
  const [viewMode, setViewMode] = useState<'feed' | 'saved'>('feed');

  const [resume, setResume] = useState<ResumeProfile | null>(() => {
    try {
      const saved = localStorage.getItem('p36_resume');
      return saved ? (JSON.parse(saved) as ResumeProfile) : null;
    } catch {
      return null;
    }
  });

  const [appliedIds, setAppliedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('p36_applied');
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [savedJobs, setSavedJobs] = useState<RankedJob[]>(() => {
    try {
      const raw = localStorage.getItem('p36_saved_jobs');
      return raw ? (JSON.parse(raw) as RankedJob[]) : [];
    } catch {
      return [];
    }
  });

  const [response, setResponse] = useState<JobsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationHint, setLocationHint] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const [inspectedJob, setInspectedJob] = useState<RankedJob | null>(null);
  const [sharedJob, setSharedJob] = useState<RankedJob | null>(null);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [companiesOpen, setCompaniesOpen] = useState(false);

  useEffect(() => {
    fetch('/api/meta')
      .then((r) => (r.ok && !isStaticHostResponse(r) ? r.json() : null))
      .then((data: { cities?: IndianCity[]; departments?: DepartmentOption[] } | null) => {
        const meta = data ?? getClientFallbackMeta();
        if (meta.cities?.length) setCities(meta.cities);
        if (meta.departments?.length) setDepartments(meta.departments);
      })
      .catch(() => {
        const meta = getClientFallbackMeta();
        setCities(meta.cities);
        setDepartments(meta.departments);
      });
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    localStorage.setItem('p36_city', city);
  }, [city]);

  useEffect(() => {
    if (resume) {
      localStorage.setItem('p36_resume', JSON.stringify(resume));
    } else {
      localStorage.removeItem('p36_resume');
    }
  }, [resume]);

  useEffect(() => {
    localStorage.setItem('p36_applied', JSON.stringify(appliedIds));
  }, [appliedIds]);

  useEffect(() => {
    const validSaved = savedJobs.filter((j) => now < j.expiresAt);
    if (validSaved.length !== savedJobs.length) {
      setSavedJobs(validSaved);
    }
    localStorage.setItem('p36_saved_jobs', JSON.stringify(validSaved));
  }, [savedJobs, now]);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city,
          department,
          platform,
          companyCategory,
          includeRemote,
          query,
          sortMode,
          resume,
        }),
      });
      if (isStaticHostResponse(res)) {
        const fallbackData = await queryClientFallbackJobs({
          city,
          department,
          platform,
          companyCategory,
          includeRemote,
          query,
          sortMode,
          resume,
        });
        setApiError(null);
        setResponse(fallbackData);
        return;
      }
      if (!res.ok) {
        setApiError(`Pulse36 API returned HTTP ${res.status}. Click Retry to reconnect.`);
        return;
      }
      const data = (await res.json()) as JobsResponse;
      setApiError(null);
      setResponse(data);
    } catch {
      try {
        const fallbackData = await queryClientFallbackJobs({
          city,
          department,
          platform,
          companyCategory,
          includeRemote,
          query,
          sortMode,
          resume,
        });
        setApiError(null);
        setResponse(fallbackData);
      } catch {
        setApiError('Unable to reach Pulse36 API server or browser job feeds.');
      }
    } finally {
      setLoading(false);
    }
  }, [city, department, platform, companyCategory, includeRemote, query, sortMode, resume]);

  useEffect(() => {
    const debounce = window.setTimeout(() => {
      void loadJobs();
    }, 160);
    return () => window.clearTimeout(debounce);
  }, [loadJobs]);

  // Fast warm-up polling while initial crawl is streaming results incrementally
  useEffect(() => {
    if (!response?.crawler.isCrawling) return;
    const warmId = window.setInterval(() => {
      void loadJobs();
    }, 2500);
    return () => window.clearInterval(warmId);
  }, [response?.crawler.isCrawling, loadJobs]);

  // Automatically pull fresh jobs into active tab without manual clicks (server crawls externally every 4h)
  useEffect(() => {
    const id = window.setInterval(() => {
      void loadJobs();
    }, CLIENT_AUTO_SYNC_MS);
    return () => window.clearInterval(id);
  }, [loadJobs]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setLocationHint('Browser geolocation unavailable — select your city manually.');
      return;
    }
    setLocating(true);
    setLocationHint(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await fetch(
            `/api/locate?lat=${encodeURIComponent(pos.coords.latitude)}&lon=${encodeURIComponent(pos.coords.longitude)}`
          );
          const data =
            res.ok && !isStaticHostResponse(res)
              ? ((await res.json()) as { city?: IndianCity })
              : { city: locateClientNearestCity(pos.coords.latitude, pos.coords.longitude) };
          if (data.city?.name) {
            setCity(data.city.name);
            setLocationHint(`Matched nearest hub: ${data.city.name}`);
          }
        } catch {
          const fallbackCity = locateClientNearestCity(pos.coords.latitude, pos.coords.longitude);
          setCity(fallbackCity.name);
          setLocationHint(`Matched nearest hub: ${fallbackCity.name}`);
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setLocationHint('Location permission declined — select your city manually.');
      },
      { timeout: 7000 }
    );
  };

  const handleMarkApplied = (jobId: string) => {
    setAppliedIds((prev) => (prev.includes(jobId) ? prev : [...prev, jobId]));
  };

  const handleToggleSave = (job: RankedJob) => {
    setSavedJobs((prev) => {
      const exists = prev.some((item) => item.id === job.id);
      if (exists) {
        return prev.filter((item) => item.id !== job.id);
      }
      return [job, ...prev];
    });
  };

  const deptLabelMap = useMemo(() => {
    const m = new Map<string, string>();
    departments.forEach((d) => m.set(d.id, d.shortLabel));
    return m;
  }, [departments]);

  const savedIds = useMemo(() => new Set(savedJobs.map((j) => j.id)), [savedJobs]);
  const appliedSet = useMemo(() => new Set(appliedIds), [appliedIds]);

  const { activeJobs } = useMemo(() => {
    const raw = response?.jobs || [];
    const valid = raw.filter((j) => now < j.expiresAt && !appliedSet.has(j.id));
    const reindexed = valid.map((job, idx) => ({
      ...job,
      queueIndex: idx + 1,
    }));
    return { activeJobs: reindexed };
  }, [response?.jobs, now, appliedSet]);

  const visibleSavedJobs = useMemo(() => {
    return savedJobs
      .filter((j) => now < j.expiresAt)
      .sort((a, b) => (sortMode === 'oldest' ? a.postedAt - b.postedAt : b.postedAt - a.postedAt))
      .map((j, idx) => ({ ...j, queueIndex: idx + 1 }));
  }, [savedJobs, now, sortMode]);

  const displayedJobs = viewMode === 'saved' ? visibleSavedJobs : activeJobs;
  const visibleInspectedJob = inspectedJob && now < inspectedJob.expiresAt ? inspectedJob : null;
  const visibleSharedJob = sharedJob && now < sharedJob.expiresAt ? sharedJob : null;
  const popularCities = useMemo(() => cities.filter((c) => c.tier === 'popular'), [cities]);

  // Dynamic SEO structured data (JSON-LD JobPosting ItemList)
  useEffect(() => {
    document.title = `Pulse36 — Just better search · ${activeJobs.length} Fresh 36h Jobs in ${city}`;
    const scriptId = 'pulse36-jsonld';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }
    const structured = {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: `Fresh 36h Verified Jobs in ${city}`,
      itemListElement: activeJobs.slice(0, 12).map((job, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        item: {
          '@type': 'JobPosting',
          title: job.title,
          datePosted: new Date(job.postedAt).toISOString(),
          validThrough: new Date(job.expiresAt).toISOString(),
          employmentType: job.employmentType || 'FULL_TIME',
          hiringOrganization: {
            '@type': 'Organization',
            name: job.company,
          },
          jobLocation: {
            '@type': 'Place',
            address: {
              '@type': 'PostalAddress',
              addressLocality: job.city,
              addressCountry: 'IN',
            },
          },
          url: job.applyUrl,
        },
      })),
    };
    script.textContent = JSON.stringify(structured);
  }, [activeJobs, city]);

  const nextCrawlMin = response?.crawler.nextCrawlAt
    ? Math.max(1, Math.ceil((response.crawler.nextCrawlAt - now) / 60000))
    : 240;
  const nextCrawlHours = Math.floor(nextCrawlMin / 60);
  const nextCrawlRemMin = nextCrawlMin % 60;
  const nextCrawlLabel =
    nextCrawlHours > 0
      ? nextCrawlRemMin > 0
        ? `${nextCrawlHours}h ${nextCrawlRemMin}m`
        : `${nextCrawlHours}h`
      : `${nextCrawlMin}m`;

  return (
    <div className="app-shell">
      {/* Minimal Cute Luxury Porcelain Header */}
      <header className="glass-3d-strong top-header">
        <div className="brand-lockup">
          <Pulse24Logo size={32} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <div className="brand-title">
              Pulse36 <span className="brand-tag">36H</span>
            </div>
            <span className="brand-tagline">Just better search</span>
          </div>
          <span className="crawler-pill" title="Crawls every 4 hours automatically; jobs vanish at 36h">
            <span className="pulse-dot" />
            <span className="live-count-chip mono">{activeJobs.length} Live</span>
            <span className="mono" style={{ color: 'var(--ink-muted)' }}>
              · {response?.crawler.isCrawling ? 'Sync…' : nextCrawlLabel}
            </span>
          </span>
        </div>

        <nav className="header-actions" aria-label="Primary actions">
          <button
            type="button"
            className={`pill-btn ${resume ? 'active' : 'pill-btn-primary'}`}
            onClick={() => setResumeOpen(true)}
          >
            <Upload size={13} />
            <span>
              {resume ? `Resume (${resume.skills.length})` : (
                <>
                  <span className="hide-xs">Upload </span>Resume
                </>
              )}
            </span>
          </button>

          <button type="button" className="pill-btn" onClick={() => setCompaniesOpen(true)}>
            <Building2 size={13} color="#141211" />
            <span>
              Companies<span className="hide-xs"> ({response?.stats.directoryCount ?? 808})</span>
            </span>
          </button>

          <button type="button" className="pill-btn" onClick={() => setSourcesOpen(true)}>
            <Radio size={13} color="#b2281e" />
            <span>Engines</span>
          </button>
        </nav>
      </header>

      {/* Unified Minimalist Porcelain Filter Dock */}
      <section className="glass-3d control-bar" aria-label="Location, department, platform and company filters">
        <nav className="scroll-strip" aria-label="Popular Indian cities">
          {popularCities.map((c) => (
            <button
              key={c.name}
              type="button"
              className={`strip-pill ${city === c.name ? 'active' : ''}`}
              onClick={() => {
                setCity(c.name);
                setViewMode('feed');
                setLocationHint(null);
              }}
            >
              {c.name}
            </button>
          ))}
          <button
            type="button"
            className={`strip-pill ${city === 'All India' ? 'active' : ''}`}
            onClick={() => {
              setCity('All India');
              setViewMode('feed');
              setLocationHint(null);
            }}
          >
            All India
          </button>
        </nav>

        <div className="control-grid">
          <label className="field-box">
            <MapPin size={15} color="#b2281e" />
            <select
              aria-label="Select city"
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setViewMode('feed');
                setLocationHint(null);
              }}
            >
              <option value="All India">All India</option>
              {cities.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} — {c.state}
                </option>
              ))}
            </select>
          </label>

          <label className="field-box">
            <Briefcase size={15} color="#141211" />
            <select
              aria-label="Select department"
              value={department}
              onChange={(e) => setDepartment(e.target.value as DepartmentId)}
            >
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.id === 'all' ? 'All Roles' : d.label}
                </option>
              ))}
            </select>
          </label>

          <label className="field-box">
            <Globe size={15} color="#b2281e" />
            <select
              aria-label="Select platform"
              value={platform}
              onChange={(e) => {
                setPlatform(e.target.value as 'all' | JobPlatform);
                setViewMode('feed');
              }}
            >
              {PLATFORM_FILTERS.map((pf) => (
                <option key={pf.id} value={pf.id}>
                  {pf.label}
                </option>
              ))}
            </select>
          </label>

          <label className="field-box">
            <Search size={15} color="#70665f" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search role, skill, or company..."
              aria-label="Search role, skill, or company"
            />
          </label>

          <button
            type="button"
            className="locate-btn"
            onClick={handleLocateMe}
            disabled={locating}
            title="Detect your current Indian city"
          >
            <LocateFixed size={14} />
            <span>{locating ? 'Locating…' : 'Locate Me'}</span>
          </button>
        </div>

        {locationHint && (
          <div style={{ fontSize: '0.74rem', color: 'var(--burnt-red-ink)', fontWeight: 700 }}>{locationHint}</div>
        )}

        <div className="control-subrow">
          <div className="chip-group">
            {COMPANY_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`filter-chip ${companyCategory === cat.id ? 'selected' : ''}`}
                onClick={() => setCompanyCategory(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="chip-group">
            {city !== 'All India' && city !== 'Remote (India)' && (
              <button
                type="button"
                className={`filter-chip ${includeRemote ? 'selected' : ''}`}
                onClick={() => setIncludeRemote((r) => !r)}
                title="Show Remote (India) openings alongside city-local openings"
              >
                + Remote
              </button>
            )}
            <button
              type="button"
              className={`filter-chip ${viewMode === 'feed' ? 'selected' : ''}`}
              onClick={() => setViewMode('feed')}
            >
              Fresh ({activeJobs.length})
            </button>
            <button
              type="button"
              className={`filter-chip ${viewMode === 'saved' ? 'selected' : ''}`}
              onClick={() => setViewMode('saved')}
            >
              <Bookmark size={12} /> Saved ({visibleSavedJobs.length})
            </button>
            <button
              type="button"
              className={`filter-chip ${sortMode === 'oldest' ? 'selected' : ''}`}
              onClick={() => {
                setSortMode('oldest');
                setViewMode('feed');
              }}
            >
              <Clock size={12} /> FIFO
            </button>
            <button
              type="button"
              className={`filter-chip ${sortMode === 'latest' ? 'selected' : ''}`}
              onClick={() => {
                setSortMode('latest');
                setViewMode('feed');
              }}
            >
              Latest
            </button>
            <button
              type="button"
              className="filter-chip"
              onClick={() => void loadJobs()}
              title="Refresh jobs"
              aria-label="Refresh jobs"
            >
              <RefreshCw size={12} className={loading ? 'spin' : ''} />
            </button>
          </div>
        </div>
      </section>

      {/* Active Resume Banner */}
      {resume && (
        <section className="glass-3d resume-strip" aria-label="Active resume filter">
          <div className="resume-main">
            <div className="resume-headline">
              <span className="match-badge">
                <Sparkles size={12} /> Resume Matching On
              </span>
              <span className="resume-file-title">
                {resume.fileName || 'Resume'} · {resume.extractedTitles[0] || 'Matched Profile'}
              </span>
            </div>
            {resume.skills.length > 0 && (
              <div className="skills-row">
                {resume.skills.slice(0, 5).map((s) => (
                  <span key={s} className="skill-chip matched">
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="resume-actions">
            {resume.suggestedDepartment !== 'all' && department !== resume.suggestedDepartment && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setDepartment(resume.suggestedDepartment)}
              >
                <CheckCircle2 size={13} /> Focus{' '}
                {deptLabelMap.get(resume.suggestedDepartment) || resume.suggestedDepartment}
              </button>
            )}
            <button type="button" className="btn-ghost" onClick={() => setResumeOpen(true)}>
              Replace
            </button>
            <button type="button" className="btn-ghost" onClick={() => setResume(null)} aria-label="Clear resume filter">
              <X size={13} /> Clear
            </button>
          </div>
        </section>
      )}

      {/* 30-Second Auto-Advancing Spotlight */}
      {viewMode === 'feed' && (
        <SpotlightCarousel
          jobs={activeJobs}
          now={now}
          savedIds={savedIds}
          onInspect={setInspectedJob}
          onToggleSave={handleToggleSave}
          onShare={setSharedJob}
        />
      )}

      {/* Reflexive 3D Postcard Grid */}
      {displayedJobs.length > 0 ? (
        <main className="postcard-grid" aria-label="Fresh 36-hour job postcards">
          {displayedJobs.map((job, idx) => (
            <JobPostcard
              key={job.id}
              job={job}
              now={now}
              index={idx}
              deptLabel={deptLabelMap.get(job.department) || job.department}
              isSaved={savedIds.has(job.id)}
              onInspect={setInspectedJob}
              onMarkApplied={handleMarkApplied}
              onToggleSave={handleToggleSave}
              onShare={setSharedJob}
            />
          ))}
        </main>
      ) : (
        <div className="glass-3d empty-state">
          {loading || (response?.crawler.isCrawling && activeJobs.length === 0) ? (
            <RefreshCw size={26} color="#b2281e" className="spin" />
          ) : (
            <Clock size={26} color={apiError ? '#9f1a1a' : '#141211'} />
          )}
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>
            {apiError
              ? 'Pulse36 Server Reconnecting'
              : viewMode === 'saved'
              ? 'No active saved jobs within 36 hours'
              : loading || response?.crawler.isCrawling
              ? `Scanning 182 career pages & live engines for ${city}…`
              : `No live <36h openings matching ${city}`}
          </h2>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)', maxWidth: 480 }}>
            {apiError
              ? apiError
              : viewMode === 'saved'
              ? 'Bookmark any fresh job card to keep it handy while it remains within its 36-hour window.'
              : loading || response?.crawler.isCrawling
              ? 'First wave results appear automatically within a few seconds—no manual refresh needed.'
              : 'All jobs shown are real direct-apply postings opened within the last 36 hours. Try switching to All India or Remote (India), or reset filters.'}
          </p>
          <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            {apiError ? (
              <button type="button" className="btn-apply" onClick={() => void loadJobs()}>
                <RefreshCw size={13} /> Retry Connection
              </button>
            ) : viewMode === 'saved' ? (
              <button type="button" className="btn-apply" onClick={() => setViewMode('feed')}>
                Back to Fresh Jobs
              </button>
            ) : loading || response?.crawler.isCrawling ? null : (
              <>
                {department !== 'all' && (
                  <button type="button" className="btn-ghost" onClick={() => setDepartment('all')}>
                    Reset Department
                  </button>
                )}
                {platform !== 'all' && (
                  <button type="button" className="btn-ghost" onClick={() => setPlatform('all')}>
                    All Platforms
                  </button>
                )}
                {companyCategory !== 'all' && (
                  <button type="button" className="btn-ghost" onClick={() => setCompanyCategory('all')}>
                    All Companies
                  </button>
                )}
                {query && (
                  <button type="button" className="btn-ghost" onClick={() => setQuery('')}>
                    Clear Search
                  </button>
                )}
                <button type="button" className="btn-apply" onClick={() => setCity('All India')}>
                  View All India Live Jobs
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {appliedIds.length > 0 && (
        <div style={{ textAlign: 'center', marginTop: 22 }}>
          <button type="button" className="btn-ghost" onClick={() => setAppliedIds([])}>
            Restore {appliedIds.length} hidden
          </button>
        </div>
      )}

      <JobDetailDrawer
        job={visibleInspectedJob}
        now={now}
        deptLabel={visibleInspectedJob ? deptLabelMap.get(visibleInspectedJob.department) || visibleInspectedJob.department : ''}
        isSaved={visibleInspectedJob ? savedIds.has(visibleInspectedJob.id) : false}
        onClose={() => setInspectedJob(null)}
        onMarkApplied={handleMarkApplied}
        onToggleSave={handleToggleSave}
        onShare={setSharedJob}
      />

      <ShareJobModal job={visibleSharedJob} now={now} onClose={() => setSharedJob(null)} />
      <CompaniesModal isOpen={companiesOpen} onClose={() => setCompaniesOpen(false)} />
      <ResumeModal isOpen={resumeOpen} onClose={() => setResumeOpen(false)} onParsed={(profile) => setResume(profile)} />
      <SourcesModal
        isOpen={sourcesOpen}
        sources={response?.sources || []}
        onClose={() => setSourcesOpen(false)}
      />
    </div>
  );
}
