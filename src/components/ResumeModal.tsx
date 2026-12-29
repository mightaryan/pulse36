import { useRef, useState } from 'react';
import { FileText, Sparkles, Upload, X } from 'lucide-react';
import type { ResumeProfile } from '../types';
import { isStaticHostResponse, parseClientFallbackResumeText } from '../utils/clientBrowserEngine';

interface ResumeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onParsed: (profile: ResumeProfile) => void;
}

const SAMPLE_RESUME_TEXT = `Aarav Sharma — Senior Full Stack Engineer (4+ years experience)
Core Stack: TypeScript, React, Next.js, Node.js, PostgreSQL, REST APIs, Docker, AWS, Tailwind CSS, CI/CD.
Experience: Architected scalable analytics web portals and payment dashboards for high-throughput B2B SaaS products in Pune.`;

async function readJsonOrError(res: Response): Promise<{ profile?: ResumeProfile; error?: string }> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/json')) {
    return (await res.json()) as { profile?: ResumeProfile; error?: string };
  }
  const text = await res.text();
  return { error: text.trim().startsWith('<') ? `Server returned HTTP ${res.status}` : text.slice(0, 180) };
}

function extractReadableStringsFromBuffer(bytes: Uint8Array): string {
  const latin = new TextDecoder('latin1').decode(bytes);
  const tjParts: string[] = [];
  for (const m of latin.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)) {
    const cleaned = m[1].replace(/\\([()\\nrt])/g, ' ').trim();
    if (cleaned.length >= 2) tjParts.push(cleaned);
  }
  if (tjParts.join(' ').length >= 25) return tjParts.join(' ');

  const ascii = latin.match(/[A-Za-z0-9][A-Za-z0-9+#.,:/@&()\- ]{4,}/g) || [];
  return ascii.join(' ');
}

async function clientExtractFileFallback(file: File): Promise<string> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.txt') || lower.endsWith('.md') || file.type.startsWith('text/')) {
    return file.text();
  }
  const buf = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder('ascii').decode(buf.subarray(0, 8));
  if (lower.endsWith('.rtf') || head.startsWith('{\\rtf')) {
    const raw = await file.text();
    return raw.replace(/\\[a-z]+-?\d* ?/gi, ' ').replace(/[{}]/g, ' ');
  }
  return extractReadableStringsFromBuffer(buf);
}

export function ResumeModal({ isOpen, onClose, onParsed }: ResumeModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const uploadFile = async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/resume/parse', { method: 'POST', body: form });

      if (isStaticHostResponse(res) || res.status >= 500) {
        const fallbackText = await clientExtractFileFallback(file);
        const profile = parseClientFallbackResumeText(fallbackText, file.name);
        if (profile) {
          onParsed(profile);
          onClose();
          return;
        }
      }

      const data = await readJsonOrError(res);
      if (!res.ok || !data.profile) {
        // One last client-side attempt if file had extractable strings
        const fallbackText = await clientExtractFileFallback(file);
        const profile = parseClientFallbackResumeText(fallbackText, file.name);
        if (profile) {
          onParsed(profile);
          onClose();
          return;
        }
        throw new Error(data.error || 'Could not extract resume text. Try a text-based PDF, DOCX, TXT, or paste below.');
      }

      onParsed(data.profile);
      onClose();
    } catch (err) {
      try {
        const fallbackText = await clientExtractFileFallback(file);
        const profile = parseClientFallbackResumeText(fallbackText, file.name);
        if (profile) {
          onParsed(profile);
          onClose();
          return;
        }
      } catch {
        // Fall through to surface clear error
      }
      setError(err instanceof Error ? err.message : 'Resume upload failed — try pasting summary text below.');
    } finally {
      setLoading(false);
    }
  };

  const submitPastedText = async (textToParse: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/resume/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: textToParse }),
      });
      if (isStaticHostResponse(res) || res.status >= 500) {
        const profile = parseClientFallbackResumeText(textToParse, 'Pasted Resume');
        if (!profile) throw new Error('Paste at least 25 characters of resume text.');
        onParsed(profile);
        onClose();
        return;
      }
      const data = await readJsonOrError(res);
      if (!res.ok || !data.profile) {
        const profile = parseClientFallbackResumeText(textToParse, 'Pasted Resume');
        if (profile) {
          onParsed(profile);
          onClose();
          return;
        }
        throw new Error(data.error || 'Could not analyze resume text');
      }
      onParsed(data.profile);
      onClose();
    } catch (err) {
      const profile = parseClientFallbackResumeText(textToParse, 'Pasted Resume');
      if (profile) {
        onParsed(profile);
        onClose();
        return;
      }
      setError(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="backdrop-overlay" onClick={onClose}>
      <div
        className="glass-3d-strong modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Upload resume to match fresh 36h jobs"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--ink-primary)' }}>
              Match Jobs With Your Resume
            </h2>
            <p style={{ margin: '3px 0 0', fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
              Zero sign-in needed · Analyzed cleanly to rank matching &lt;36h postcards.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <div
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void uploadFile(file);
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.doc,.docx,.txt,.rtf,.md,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,application/rtf"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadFile(file);
              e.target.value = '';
            }}
          />
          <Upload size={22} color="#b2281e" style={{ marginBottom: 6 }} />
          <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--ink-primary)' }}>
            {loading ? 'Extracting skills & role titles…' : 'Tap or drop PDF, DOC, DOCX, or TXT resume'}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', marginTop: 3 }}>
            Up to 12 MB · Processed in memory only
          </div>
        </div>

        <div style={{ margin: '14px 0 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-secondary)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <FileText size={13} /> Or paste resume summary / skills
          </span>
          <button
            type="button"
            className="btn-ghost"
            style={{ padding: '4px 10px', fontSize: '0.72rem' }}
            onClick={() => setPastedText(SAMPLE_RESUME_TEXT)}
          >
            <Sparkles size={12} color="#b2281e" /> Fill sample
          </button>
        </div>

        <textarea
          rows={4}
          className="clay-textarea"
          value={pastedText}
          onChange={(e) => setPastedText(e.target.value)}
          placeholder="Paste your job titles, experience, and core skills..."
          style={{ resize: 'vertical' }}
        />

        {error && (
          <p style={{ color: 'var(--burnt-red-ink)', fontSize: '0.8rem', margin: '8px 0 0', fontWeight: 700 }}>
            {error}
          </p>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-apply"
            disabled={loading || pastedText.trim().length < 25}
            onClick={() => void submitPastedText(pastedText)}
            style={{ opacity: loading || pastedText.trim().length < 25 ? 0.55 : 1 }}
          >
            Match Fresh Postcards
          </button>
        </div>
      </div>
    </div>
  );
}
