import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  KeyRound,
  Link2,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { JobPlatform, SourceStatus } from '../types';
import { getClientFallbackEngineStats, isStaticHostResponse } from '../utils/clientBrowserEngine';

interface CustomFeedInfo {
  id: string;
  label: string;
  url: string;
  defaultPlatform: JobPlatform;
  onlySettledCompanies: boolean;
  addedAt: number;
  lastCrawledAt?: number;
  lastJobCount?: number;
  lastError?: string;
}

interface PortalAccessItem {
  portal: string;
  status: 'live-auto' | 'configurable' | 'blocked-public-ssr' | 'blocked-403';
  note: string;
}

interface CustomEngineStatsResponse {
  customFeedCount: number;
  customFeeds: CustomFeedInfo[];
  totalCustomImportedAccepted: number;
  partnerApis: {
    joobleConfigured: boolean;
    careerjetConfigured: boolean;
  };
  portalAccessReport: PortalAccessItem[];
  sources?: SourceStatus[];
}

interface ImportResultSummary {
  detectedFormat: string;
  totalParsed: number;
  acceptedCount: number;
  expiredSkipped: number;
  nonSettledSkipped: number;
  invalidUrlSkipped: number;
  scamBlocked: number;
  platformCounts: Record<string, number>;
}

interface SourcesModalProps {
  isOpen: boolean;
  sources: SourceStatus[];
  onClose: () => void;
  onKeysSaved: () => void;
}

type ModalTab = 'overview' | 'openapi' | 'apis' | 'custom';

interface OpenApiV1Engines {
  openSourceLicense: string;
  totalActiveJobs: number;
  countsByPlatform: Record<string, number>;
}

const PLATFORM_OPTIONS: Array<{ value: '' | JobPlatform; label: string }> = [
  { value: '', label: 'Auto-detect from URL / site column' },
  { value: 'Naukri', label: 'Naukri' },
  { value: 'Glassdoor', label: 'Glassdoor' },
  { value: 'Indeed', label: 'Indeed' },
  { value: 'LinkedIn', label: 'LinkedIn' },
  { value: 'Shine', label: 'Shine' },
  { value: 'Direct ATS', label: 'Direct ATS' },
  { value: 'Custom Feed', label: 'Custom Feed' },
];

export function SourcesModal({ isOpen, sources, onClose, onKeysSaved }: SourcesModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('overview');

  // Partner API Keys
  const [rapidApiKey, setRapidApiKey] = useState('');
  const [serpApiKey, setSerpApiKey] = useState('');
  const [joobleApiKey, setJoobleApiKey] = useState('');
  const [careerjetAffId, setCareerjetAffId] = useState('');
  const [adzunaAppId, setAdzunaAppId] = useState('');
  const [adzunaAppKey, setAdzunaAppKey] = useState('');
  const [savingKeys, setSavingKeys] = useState(false);
  const [apiFeedback, setApiFeedback] = useState<string | null>(null);

  // Custom Engine Stats & Feeds
  const [engineStats, setEngineStats] = useState<CustomEngineStatsResponse | null>(null);
  const [openApiStats, setOpenApiStats] = useState<OpenApiV1Engines | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [feedUrl, setFeedUrl] = useState('');
  const [feedLabel, setFeedLabel] = useState('');
  const [feedPlatform, setFeedPlatform] = useState<JobPlatform>('Custom Feed');
  const [feedOnlySettled, setFeedOnlySettled] = useState(true);
  const [addingFeed, setAddingFeed] = useState(false);
  const [feedFeedback, setFeedFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  // Optional CSV/JSON Export Bridge
  const [importPayload, setImportPayload] = useState('');
  const [importPlatform, setImportPlatform] = useState<'' | JobPlatform>('');
  const [importOnlySettled, setImportOnlySettled] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ImportResultSummary | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadEngineStats = useCallback(async () => {
    setLoadingStats(true);
    setStatsError(null);
    try {
      const res = await fetch('/api/engines/custom', { cache: 'no-store' });
      if (isStaticHostResponse(res)) {
        setEngineStats(getClientFallbackEngineStats());
        return;
      }
      if (!res.ok) {
        setStatsError(`Unable to load engine status (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as CustomEngineStatsResponse;
      setEngineStats(data);
      fetch('/api/v1/engines', { cache: 'no-store' })
        .then((r) => (r.ok && !isStaticHostResponse(r) ? r.json() : null))
        .then((d: OpenApiV1Engines | null) => {
          if (d) setOpenApiStats(d);
        })
        .catch(() => {});
    } catch {
      setEngineStats(getClientFallbackEngineStats());
    } finally {
      setLoadingStats(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void loadEngineStats();
    }
  }, [isOpen, loadEngineStats]);

  if (!isOpen) return null;

  async function handleSaveKeys(e: React.FormEvent) {
    e.preventDefault();
    setSavingKeys(true);
    setApiFeedback(null);
    try {
      const res = await fetch('/api/sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rapidApiKey: rapidApiKey.trim() || undefined,
          serpApiKey: serpApiKey.trim() || undefined,
          joobleApiKey: joobleApiKey.trim() || undefined,
          careerjetAffId: careerjetAffId.trim() || undefined,
          adzunaAppId: adzunaAppId.trim() || undefined,
          adzunaAppKey: adzunaAppKey.trim() || undefined,
        }),
      });
      if (isStaticHostResponse(res)) {
        throw new Error('Static host mode active — deploy on Vercel or Node backend (npm start) to configure server API keys.');
      }
      if (!res.ok) throw new Error('Failed to save partner API credentials');
      setApiFeedback('Partner APIs connected—Pulse36 now includes them automatically in every hourly sweep.');
      await loadEngineStats();
      onKeysSaved();
    } catch (err) {
      setApiFeedback(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingKeys(false);
    }
  }

  async function handleBatchImport() {
    if (!importPayload.trim()) {
      setImportError('Paste JSON or CSV records (or upload a file) first.');
      return;
    }
    setImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const res = await fetch('/api/engines/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload: importPayload,
          defaultPlatform: importPlatform || undefined,
          onlySettledCompanies: importOnlySettled,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed');
      setImportResult(data as ImportResultSummary);
      await loadEngineStats();
      onKeysSaved();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  }

  async function handleFileUpload(file: File) {
    setImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('onlySettledCompanies', String(importOnlySettled));
      if (importPlatform) form.append('defaultPlatform', importPlatform);
      const res = await fetch('/api/engines/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'File upload failed');
      setImportResult(data as ImportResultSummary);
      await loadEngineStats();
      onKeysSaved();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setImporting(false);
    }
  }

  async function handleAddFeed(e: React.FormEvent) {
    e.preventDefault();
    if (!feedUrl.trim()) return;
    setAddingFeed(true);
    setFeedFeedback(null);
    try {
      const res = await fetch('/api/engines/feeds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: feedUrl.trim(),
          label: feedLabel.trim() || undefined,
          defaultPlatform: feedPlatform,
          onlySettledCompanies: feedOnlySettled,
        }),
      });
      const data = await res.json();
      if (!res.ok && !data.feed) throw new Error(data.error || 'Failed to subscribe feed');
      if (data.error) {
        setFeedFeedback({ text: `Subscribed for hourly autopilot; initial note: ${data.error}`, isError: true });
      } else {
        setFeedFeedback({ text: `Subscribed! Auto-polling hourly (${data.importedCount ?? 0} fresh <36h jobs added).` });
      }
      setFeedUrl('');
      setFeedLabel('');
      await loadEngineStats();
      onKeysSaved();
    } catch (err) {
      setFeedFeedback({ text: err instanceof Error ? err.message : 'Failed to subscribe feed', isError: true });
    } finally {
      setAddingFeed(false);
    }
  }

  async function handleDeleteFeed(id: string) {
    await fetch(`/api/engines/feeds/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadEngineStats();
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    height: 36,
    padding: '0 11px',
    borderRadius: 10,
    border: '1px solid rgba(148,163,184,0.2)',
    background: 'rgba(6, 9, 19, 0.75)',
    color: 'var(--ink-primary)',
    fontSize: '0.8rem',
  };

  return (
    <div className="backdrop-overlay" onClick={onClose}>
      <div
        className="glass-3d-strong modal-card"
        style={{ width: 'min(680px, 100%)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Radio size={20} color="#34d399" />
            <div>
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                Pulse36 Autopilot Engine
              </h2>
              <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                100% automatic hourly sweeps across open portals &amp; career pages · Auto-expires at 36h
              </p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close engine modal">
            <X size={16} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          <button
            type="button"
            className={`strip-pill ${activeTab === 'overview' ? 'active' : ''}`}
            onClick={() => setActiveTab('overview')}
          >
            Autopilot Status
          </button>
          <button
            type="button"
            className={`strip-pill ${activeTab === 'openapi' ? 'active' : ''}`}
            onClick={() => setActiveTab('openapi')}
          >
            Open-Source API v1
          </button>
          <button
            type="button"
            className={`strip-pill ${activeTab === 'apis' ? 'active' : ''}`}
            onClick={() => setActiveTab('apis')}
          >
            Backup APIs (Naukri / Glassdoor)
          </button>
          <button
            type="button"
            className={`strip-pill ${activeTab === 'custom' ? 'active' : ''}`}
            onClick={() => setActiveTab('custom')}
          >
            Optional Custom Feeds
          </button>
        </div>

        {/* TAB 1: AUTOPILOT STATUS */}
        {activeTab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 12,
                border: '1px solid rgba(52, 211, 153, 0.28)',
                background: 'rgba(16, 185, 129, 0.08)',
                fontSize: '0.76rem',
                color: '#6ee7b7',
                fontWeight: 600,
              }}
            >
              Autopilot Running: Server crawls every 60 minutes automatically, removes expired (&gt;36h) posts every 60s, and updates open tabs automatically.
            </div>

            {(() => {
              const displaySources = sources.length > 0 ? sources : engineStats?.sources || [];
              if (loadingStats && displaySources.length === 0) {
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 12px', fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                    <RefreshCw size={14} className="spin" color="#38bdf8" />
                    Loading autopilot engine status…
                  </div>
                );
              }
              if (statsError && displaySources.length === 0) {
                return (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '12px', borderRadius: 12, border: '1px solid rgba(251, 113, 133, 0.35)', background: 'rgba(251, 113, 133, 0.08)', fontSize: '0.8rem', color: '#fda4af' }}>
                    <span>{statsError}</span>
                    <button type="button" className="btn-ghost" onClick={() => void loadEngineStats()}>
                      <RefreshCw size={12} /> Retry
                    </button>
                  </div>
                );
              }
              return (
                <div style={{ display: 'grid', gap: 8 }}>
                  {displaySources.map((s) => (
                    <div
                      key={s.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '9px 12px',
                        borderRadius: 12,
                        border: '1px solid rgba(148,163,184,0.16)',
                        background: 'rgba(255,255,255,0.03)',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--ink-primary)' }}>{s.name}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>{s.note}</div>
                      </div>
                      <span
                        className={`ttl-pill ${s.configured ? 'ttl-safe' : ''}`}
                        style={
                          s.configured
                            ? undefined
                            : { background: 'rgba(148,163,184,0.12)', color: 'var(--ink-muted)', flexShrink: 0 }
                        }
                      >
                        {s.configured ? (
                          <>
                            <CheckCircle2 size={11} /> Auto · Live
                          </>
                        ) : (
                          'Key Needed'
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })()}

            {engineStats?.portalAccessReport && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 14,
                  border: '1px solid rgba(251, 191, 36, 0.25)',
                  background: 'rgba(251, 191, 36, 0.05)',
                }}
              >
                <div style={{ marginBottom: 6 }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#fde68a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <AlertTriangle size={14} /> Why Naukri, Glassdoor &amp; Indeed Require a Partner API Key
                  </span>
                </div>
                <div style={{ display: 'grid', gap: 6 }}>
                  {engineStats.portalAccessReport
                    .filter((item) => item.status === 'blocked-public-ssr' || item.status === 'blocked-403')
                    .map((item) => (
                      <div key={item.portal} style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
                        <strong style={{ color: 'var(--ink-primary)' }}>{item.portal}:</strong> {item.note}
                      </div>
                    ))}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                  <button type="button" className="btn-apply" onClick={() => setActiveTab('apis')}>
                    <KeyRound size={13} /> Connect Partner API Once for Hourly Autopilot
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: OPEN-SOURCE API V1 */}
        {activeTab === 'openapi' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 12,
                border: '1px solid rgba(56, 189, 248, 0.28)',
                background: 'rgba(56, 189, 248, 0.06)',
                fontSize: '0.76rem',
                color: '#bae6fd',
                lineHeight: 1.45,
              }}
            >
              <strong>MIT Open-Source Jobs API (`/api/v1`)</strong> — Self-hosted REST + OpenAPI 3.1 endpoints combining LinkedIn India, Shine.com, 227+ ATS career portals, open remote feeds, and configured SerpApi/JSearch backup engines.
            </div>

            {openApiStats && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {Object.entries(openApiStats.countsByPlatform).map(([plat, cnt]) => (
                  <span key={plat} className="ttl-pill ttl-safe">
                    {plat}: {cnt}
                  </span>
                ))}
              </div>
            )}

            <div style={{ display: 'grid', gap: 8 }}>
              {[
                { label: 'All <36h Verified Jobs', path: '/api/v1/jobs?city=All%20India&limit=50' },
                { label: 'LinkedIn India Feed', path: '/api/v1/jobs/platform/linkedin' },
                { label: 'Naukri Backup Feed', path: '/api/v1/jobs/platform/naukri' },
                { label: 'Glassdoor Backup Feed', path: '/api/v1/jobs/platform/glassdoor' },
                { label: 'Direct ATS Career Portals', path: '/api/v1/jobs/platform/direct-ats' },
                { label: 'Live Engine Metrics', path: '/api/v1/engines' },
                { label: 'OpenAPI 3.1 Specification', path: '/api/v1/openapi.json' },
              ].map((ep) => (
                <a
                  key={ep.path}
                  href={ep.path}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '8px 12px',
                    borderRadius: 10,
                    border: '1px solid rgba(148,163,184,0.16)',
                    background: 'rgba(255,255,255,0.03)',
                    color: 'var(--ink-primary)',
                    textDecoration: 'none',
                    fontSize: '0.78rem',
                  }}
                >
                  <span style={{ fontWeight: 700 }}>{ep.label}</span>
                  <code className="mono" style={{ fontSize: '0.72rem', color: '#38bdf8' }}>
                    GET {ep.path}
                  </code>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: PARTNER SEARCH APIS */}
        {activeTab === 'apis' && (
          <form onSubmit={handleSaveKeys} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            <div style={{ fontSize: '0.77rem', color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
              Add your API credentials once (or place them in <code className="mono">.env</code>)—Pulse36 automatically includes <strong>Naukri, Glassdoor, Indeed &amp; LinkedIn</strong> in every hourly autopilot sweep.
            </div>

            <div style={{ display: 'grid', gap: 10 }}>
              <label style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--ink-secondary)' }}>
                  RapidAPI JSearch Key (Naukri, Glassdoor, Indeed via Google Jobs)
                </span>
                <input
                  type="password"
                  value={rapidApiKey}
                  onChange={(e) => setRapidApiKey(e.target.value)}
                  placeholder="Optional X-RapidAPI-Key"
                  style={inputStyle}
                />
              </label>

              <label style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--ink-secondary)' }}>
                  SerpApi Key (Google Jobs India — Naukri, Glassdoor, Indeed)
                </span>
                <input
                  type="password"
                  value={serpApiKey}
                  onChange={(e) => setSerpApiKey(e.target.value)}
                  placeholder="Optional SERPAPI_KEY"
                  style={inputStyle}
                />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--ink-secondary)' }}>
                    Jooble REST API Key ({engineStats?.partnerApis.joobleConfigured ? 'Active' : 'Optional'})
                  </span>
                  <input
                    type="password"
                    value={joobleApiKey}
                    onChange={(e) => setJoobleApiKey(e.target.value)}
                    placeholder="jooble.org/api/about key"
                    style={inputStyle}
                  />
                </label>

                <label style={{ display: 'grid', gap: 4 }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--ink-secondary)' }}>
                    Careerjet India Affiliate ID ({engineStats?.partnerApis.careerjetConfigured ? 'Active' : 'Optional'})
                  </span>
                  <input
                    type="text"
                    value={careerjetAffId}
                    onChange={(e) => setCareerjetAffId(e.target.value)}
                    placeholder="careerjet.co.in affid"
                    style={inputStyle}
                  />
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input
                  type="text"
                  value={adzunaAppId}
                  onChange={(e) => setAdzunaAppId(e.target.value)}
                  placeholder="Adzuna App ID (optional)"
                  style={inputStyle}
                />
                <input
                  type="password"
                  value={adzunaAppKey}
                  onChange={(e) => setAdzunaAppKey(e.target.value)}
                  placeholder="Adzuna App Key (optional)"
                  style={inputStyle}
                />
              </div>
            </div>

            {apiFeedback && (
              <div style={{ fontSize: '0.77rem', color: '#34d399', fontWeight: 600 }}>{apiFeedback}</div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button type="button" className="btn-ghost" onClick={onClose}>
                Close
              </button>
              <button type="submit" className="btn-apply" disabled={savingKeys}>
                <KeyRound size={14} /> {savingKeys ? 'Activating…' : 'Enable on Hourly Autopilot'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: OPTIONAL CUSTOM FEEDS & EXPORT BRIDGE */}
        {activeTab === 'custom' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <form
              onSubmit={handleAddFeed}
              style={{
                padding: 14,
                borderRadius: 14,
                border: '1px solid rgba(52, 211, 153, 0.22)',
                background: 'rgba(16, 185, 129, 0.04)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div>
                <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--ink-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Link2 size={14} color="#34d399" /> Subscribe Custom Public RSS / Atom / JSON Feed
                </div>
                <div style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                  Once added, subscribed feeds run automatically every hour alongside the core 220+ company crawler.
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 8 }}>
                <input
                  type="url"
                  value={feedUrl}
                  onChange={(e) => setFeedUrl(e.target.value)}
                  placeholder="https://example.com/jobs.rss or jobs.json"
                  style={inputStyle}
                  required
                />
                <input
                  type="text"
                  value={feedLabel}
                  onChange={(e) => setFeedLabel(e.target.value)}
                  placeholder="Feed label (optional)"
                  style={inputStyle}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <select
                    aria-label="Default feed platform"
                    value={feedPlatform}
                    onChange={(e) => setFeedPlatform(e.target.value as JobPlatform)}
                    style={{ ...inputStyle, width: 170 }}
                  >
                    {PLATFORM_OPTIONS.filter((o) => o.value !== '').map((opt) => (
                      <option key={opt.label} value={opt.value}>
                        Tag: {opt.label}
                      </option>
                    ))}
                  </select>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
                    <input
                      type="checkbox"
                      checked={feedOnlySettled}
                      onChange={(e) => setFeedOnlySettled(e.target.checked)}
                    />
                    Settled companies only
                  </label>
                </div>

                <button type="submit" className="btn-apply" disabled={addingFeed}>
                  <Plus size={13} /> {addingFeed ? 'Subscribing…' : 'Subscribe & Enable Hourly'}
                </button>
              </div>

              {feedFeedback && (
                <div style={{ fontSize: '0.75rem', color: feedFeedback.isError ? '#fda4af' : '#6ee7b7', fontWeight: 600 }}>
                  {feedFeedback.text}
                </div>
              )}

              {engineStats && engineStats.customFeeds.length > 0 && (
                <div style={{ display: 'grid', gap: 6, marginTop: 4 }}>
                  {engineStats.customFeeds.map((feed) => (
                    <div
                      key={feed.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '7px 10px',
                        borderRadius: 10,
                        border: '1px solid rgba(148,163,184,0.14)',
                        background: 'rgba(6, 9, 19, 0.5)',
                        fontSize: '0.75rem',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                          {feed.label} · {feed.defaultPlatform} ({feed.lastJobCount ?? 0} fresh)
                        </div>
                        <div
                          style={{
                            color: feed.lastError ? '#fda4af' : 'var(--ink-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {feed.lastError || feed.url}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Remove ${feed.label}`}
                        onClick={() => void handleDeleteFeed(feed.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </form>

            {/* Optional Offline CSV/JSON Importer folded cleanly */}
            <details
              style={{
                padding: 12,
                borderRadius: 14,
                border: '1px solid rgba(148,163,184,0.18)',
                background: 'rgba(255,255,255,0.02)',
              }}
            >
              <summary style={{ cursor: 'pointer', fontSize: '0.82rem', fontWeight: 700, color: 'var(--ink-secondary)' }}>
                Advanced: Import Offline CSV / JSON Export (python-jobspy / Webhook)
              </summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                    Supports <code className="mono">POST /api/engines/import</code> JSON/CSV schemas with automatic 36h expiry.
                  </span>
                  <button type="button" className="btn-ghost" onClick={() => fileInputRef.current?.click()}>
                    <FileUp size={13} /> Upload .csv / .json
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.json,text/csv,application/json"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, alignItems: 'center' }}>
                  <select
                    aria-label="Imported jobs platform"
                    value={importPlatform}
                    onChange={(e) => setImportPlatform(e.target.value as '' | JobPlatform)}
                    style={inputStyle}
                  >
                    {PLATFORM_OPTIONS.map((opt) => (
                      <option key={opt.label} value={opt.value}>
                        Platform: {opt.label}
                      </option>
                    ))}
                  </select>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', color: 'var(--ink-secondary)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={importOnlySettled}
                      onChange={(e) => setImportOnlySettled(e.target.checked)}
                    />
                    Settled Only
                  </label>
                </div>

                <textarea
                  rows={4}
                  value={importPayload}
                  onChange={(e) => setImportPayload(e.target.value)}
                  placeholder="Paste CSV or JSON job export records..."
                  style={{
                    width: '100%',
                    borderRadius: 12,
                    border: '1px solid rgba(148,163,184,0.2)',
                    background: 'rgba(6, 9, 19, 0.78)',
                    color: 'var(--ink-primary)',
                    padding: 10,
                    fontSize: '0.76rem',
                    fontFamily: 'var(--font-mono)',
                    resize: 'vertical',
                  }}
                />

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn-apply"
                    onClick={() => void handleBatchImport()}
                    disabled={importing}
                  >
                    {importing ? 'Importing...' : 'Import Batch'}
                  </button>
                </div>

                {importError && <div style={{ fontSize: '0.76rem', color: '#fda4af', fontWeight: 600 }}>{importError}</div>}
                {importResult && (
                  <div style={{ padding: '8px 10px', borderRadius: 10, background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.25)', fontSize: '0.75rem', color: '#6ee7b7' }}>
                    Imported {importResult.acceptedCount} of {importResult.totalParsed} ({importResult.detectedFormat.toUpperCase()}). Skipped: &gt;36h={importResult.expiredSkipped}, Non-settled={importResult.nonSettledSkipped}, Bad URL={importResult.invalidUrlSkipped}, Scam={importResult.scamBlocked}.
                  </div>
                )}
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
