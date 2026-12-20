import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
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

type ModalTab = 'overview' | 'custom' | 'apis';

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
  const [loadingStats, setLoadingStats] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [feedUrl, setFeedUrl] = useState('');
  const [feedLabel, setFeedLabel] = useState('');
  const [feedPlatform, setFeedPlatform] = useState<JobPlatform>('Custom Feed');
  const [feedOnlySettled, setFeedOnlySettled] = useState(true);
  const [addingFeed, setAddingFeed] = useState(false);
  const [syncingFeeds, setSyncingFeeds] = useState(false);
  const [feedFeedback, setFeedFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  // Batch JSON / CSV Importer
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
      if (!res.ok) {
        setStatsError(`Unable to load live engine status (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as CustomEngineStatsResponse;
      setEngineStats(data);
    } catch {
      setStatsError('Could not connect to Pulse36 API to read live engines.');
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
      if (!res.ok) throw new Error('Failed to save partner API credentials');
      setApiFeedback('Partner API credentials saved and triggered.');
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
      if (!res.ok && !data.feed) throw new Error(data.error || 'Failed to add feed');
      if (data.error) {
        setFeedFeedback({ text: `Added feed, initial fetch note: ${data.error}`, isError: true });
      } else {
        setFeedFeedback({ text: `Feed added! Imported ${data.importedCount ?? 0} verified <36h jobs.` });
      }
      setFeedUrl('');
      setFeedLabel('');
      await loadEngineStats();
      onKeysSaved();
    } catch (err) {
      setFeedFeedback({ text: err instanceof Error ? err.message : 'Failed to register feed', isError: true });
    } finally {
      setAddingFeed(false);
    }
  }

  async function handleSyncFeeds() {
    setSyncingFeeds(true);
    setFeedFeedback(null);
    try {
      const res = await fetch('/api/engines/crawl', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sync failed');
      setFeedFeedback({ text: `Custom engine sync complete: ${data.acceptedCount ?? 0} verified <36h jobs ingested.` });
      await loadEngineStats();
      onKeysSaved();
    } catch (err) {
      setFeedFeedback({ text: err instanceof Error ? err.message : 'Sync failed', isError: true });
    } finally {
      setSyncingFeeds(false);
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
                Pulse36 Crawler &amp; Custom Engine Hub
              </h2>
              <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                Runs automatically every hour across open portals, configured APIs &amp; Custom Engine feeds (36h max from original post)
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
            Live Engines &amp; Access Audit
          </button>
          <button
            type="button"
            className={`strip-pill ${activeTab === 'custom' ? 'active' : ''}`}
            onClick={() => setActiveTab('custom')}
          >
            Custom Engine &amp; Batch Import
          </button>
          <button
            type="button"
            className={`strip-pill ${activeTab === 'apis' ? 'active' : ''}`}
            onClick={() => setActiveTab('apis')}
          >
            Partner Search APIs
          </button>
        </div>

        {/* TAB 1: OVERVIEW & ACCESS AUDIT */}
        {activeTab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {(() => {
              const displaySources = sources.length > 0 ? sources : engineStats?.sources || [];
              if (loadingStats && displaySources.length === 0) {
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 12px', fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                    <RefreshCw size={14} className="spin" color="#38bdf8" />
                    Loading live engine status…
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
                            <CheckCircle2 size={11} /> Live
                          </>
                        ) : (
                          'Standby'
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
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#fde68a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <AlertTriangle size={14} /> Naukri, Glassdoor &amp; Indeed Technical Access Status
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
                  <button type="button" className="btn-apply" onClick={() => setActiveTab('custom')}>
                    <Database size={13} /> Open Custom Importer / Feeds
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => setActiveTab('apis')}>
                    <KeyRound size={13} /> Connect JSearch / SerpApi / Jooble
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: CUSTOM ENGINE & BATCH IMPORTER */}
        {activeTab === 'custom' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Batch JSON / CSV Importer */}
            <div
              style={{
                padding: 14,
                borderRadius: 14,
                border: '1px solid rgba(56, 189, 248, 0.24)',
                background: 'rgba(56, 189, 248, 0.04)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--ink-primary)' }}>
                    1. Batch Import (CSV / JSON — python-jobspy, Naukri, Glassdoor &amp; Indeed)
                  </div>
                  <div style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                    Automatically validates &lt;=36h expiry, direct apply links, ScamGuard, JD summaries, and platform badges.
                  </div>
                </div>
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
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: '0.76rem',
                    color: 'var(--ink-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={importOnlySettled}
                    onChange={(e) => setImportOnlySettled(e.target.checked)}
                  />
                  808 Settled Companies Only
                </label>
              </div>

              <textarea
                rows={5}
                value={importPayload}
                onChange={(e) => setImportPayload(e.target.value)}
                placeholder={'Paste CSV (site,title,company,location,job_url_direct,job_url,date_posted,description) or JSON array...'}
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

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                  Endpoint: <code className="mono">POST /api/engines/import</code>
                </span>
                <button
                  type="button"
                  className="btn-apply"
                  onClick={() => void handleBatchImport()}
                  disabled={importing}
                >
                  {importing ? 'Importing...' : 'Import Into Live Feed'}
                </button>
              </div>

              {importError && (
                <div style={{ fontSize: '0.77rem', color: '#fda4af', fontWeight: 600 }}>{importError}</div>
              )}

              {importResult && (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'rgba(16, 185, 129, 0.1)',
                    border: '1px solid rgba(16, 185, 129, 0.25)',
                    fontSize: '0.75rem',
                    color: '#6ee7b7',
                  }}
                >
                  <strong>Imported {importResult.acceptedCount}</strong> of {importResult.totalParsed} rows ({importResult.detectedFormat.toUpperCase()}). Skipped: &gt;36h={importResult.expiredSkipped}, Non-settled={importResult.nonSettledSkipped}, Bad URL={importResult.invalidUrlSkipped}, Scam={importResult.scamBlocked}.
                </div>
              )}
            </div>

            {/* Custom Public Feed Poller */}
            <form
              onSubmit={handleAddFeed}
              style={{
                padding: 14,
                borderRadius: 14,
                border: '1px solid rgba(148,163,184,0.18)',
                background: 'rgba(255,255,255,0.03)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--ink-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Link2 size={14} color="#34d399" /> 2. Custom Public Feed Engine (Hourly Auto-Poll)
                  </div>
                  <div style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                    Active feeds auto-crawl every hour automatically — no manual trigger needed. Optional: add any public RSS, Atom, JSON Feed, or Schema.org URL.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => void handleSyncFeeds()}
                  disabled={syncingFeeds}
                >
                  <RefreshCw size={12} className={syncingFeeds ? 'spin' : ''} /> Sync Now
                </button>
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
                  <Plus size={13} /> {addingFeed ? 'Adding...' : 'Add & Fetch Feed'}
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
          </div>
        )}

        {/* TAB 3: SANCTIONED PARTNER SEARCH APIS */}
        {activeTab === 'apis' && (
          <form onSubmit={handleSaveKeys} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            <div style={{ fontSize: '0.77rem', color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
              Connect sanctioned aggregator APIs to pull <strong>Naukri, Glassdoor, Indeed &amp; LinkedIn</strong> results automatically without anti-bot blocks (all strictly pruned to <strong>&lt;= 36h</strong>).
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
                    Jooble REST API Key (Free Partner Key · {engineStats?.partnerApis.joobleConfigured ? 'Active' : 'Optional'})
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
                <KeyRound size={14} /> {savingKeys ? 'Saving...' : 'Save Partner API Keys'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
