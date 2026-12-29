import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Mail, MessageCircle, Send, Share2, X } from 'lucide-react';
import type { RankedJob } from '../types';
import { formatRemainingTtl } from '../utils/time';

interface ShareJobModalProps {
  job: RankedJob | null;
  now: number;
  onClose: () => void;
}

export function buildJobShareMessage(job: RankedJob, now: number): string {
  const ttl = formatRemainingTtl(job.expiresAt, now);
  const catLabel =
    job.companyCategory === 'product'
      ? 'Product-Based'
      : job.companyCategory === 'service'
      ? 'Service-Based'
      : 'Startup';
  const lines = [
    `Fresh Job (<36h) · ${job.city}`,
    `Role: ${job.title}`,
    `Company: ${job.company} (${catLabel})`,
    job.salary ? `Compensation: ${job.salary}` : null,
    job.skills.length > 0 ? `Key Skills: ${job.skills.slice(0, 5).join(', ')}` : null,
    `Window: ${ttl}`,
    `Apply: ${job.applyUrl}`,
  ].filter(Boolean);
  return lines.join('\n');
}

export function ShareJobModal({ job, now, onClose }: ShareJobModalProps) {
  const defaultMessage = useMemo(() => (job ? buildJobShareMessage(job, now) : ''), [job, now]);
  const [messageText, setMessageText] = useState(defaultMessage);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setMessageText(defaultMessage);
    setCopied(false);
  }, [job?.id]);

  if (!job) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = messageText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleNativeShare = async () => {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: `${job.title} at ${job.company}`,
        text: messageText,
        url: job.applyUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const encodedMsg = encodeURIComponent(messageText);
  const encodedUrl = encodeURIComponent(job.applyUrl);
  const encodedSubj = encodeURIComponent(`${job.title} — ${job.company} (${job.city})`);

  return (
    <div className="backdrop-overlay" onClick={onClose}>
      <div
        className="glass-3d-strong modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Share job post into a message"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 7, color: 'var(--ink-primary)' }}>
              <Share2 size={17} color="#b2281e" /> Share Job Message
            </h2>
            <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              Send this verified &lt;36h postcard directly to someone in a message.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close share dialog">
            <X size={16} />
          </button>
        </div>

        <textarea
          rows={6}
          className="clay-textarea"
          value={messageText}
          onChange={(e) => setMessageText(e.target.value)}
          aria-label="Editable share message"
          style={{ resize: 'vertical' }}
        />

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn-apply" onClick={() => void handleCopy()}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied Message' : 'Copy Message'}
          </button>

          <a
            href={`https://wa.me/?text=${encodedMsg}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ghost"
            style={{ textDecoration: 'none', color: 'var(--emerald)', background: 'var(--emerald-soft)' }}
          >
            <MessageCircle size={14} /> WhatsApp
          </a>

          <a
            href={`https://t.me/share/url?url=${encodedUrl}&text=${encodedMsg}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ghost"
            style={{ textDecoration: 'none', color: 'var(--ink-primary)' }}
          >
            <Send size={14} /> Telegram
          </a>

          <a href={`sms:?body=${encodedMsg}`} className="btn-ghost" style={{ textDecoration: 'none' }}>
            SMS
          </a>

          <a href={`mailto:?subject=${encodedSubj}&body=${encodedMsg}`} className="btn-ghost" style={{ textDecoration: 'none' }}>
            <Mail size={14} /> Email
          </a>

          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button type="button" className="btn-ghost" onClick={() => void handleNativeShare()}>
              <Share2 size={14} /> System Share
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
