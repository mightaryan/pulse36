import { useState } from 'react';
import type { JobPlatform } from '../types';

export function Pulse24Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="p36gPorcelain" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2E2A28" />
          <stop offset="100%" stopColor="#141211" />
        </linearGradient>
        <linearGradient id="p36gBurnt" x1="10" y1="8" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#DF4A3D" />
          <stop offset="100%" stopColor="#A9241B" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="14" fill="url(#p36gPorcelain)" stroke="rgba(255,255,255,0.22)" />
      <circle cx="20" cy="20" r="10.5" stroke="#FAF6EF" strokeWidth="2.3" strokeDasharray="50 14" strokeLinecap="round" />
      <path d="M20 13V20L25 23.2" stroke="url(#p36gBurnt)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="29.5" cy="10.5" r="3.4" fill="url(#p36gBurnt)" stroke="#FAF6EF" strokeWidth="1.2" />
    </svg>
  );
}

const PALETTES: Array<[string, string]> = [
  ['#141211', '#38322F'],
  ['#841812', '#C93A2E'],
  ['#3B2F2F', '#6E5A52'],
  ['#7F1D1D', '#B91C1C'],
  ['#5C4033', '#8C624A'],
];

const LOGO_DOMAIN_ALIASES: Record<string, string> = {
  'tcs.com': 'www.tcs.com',
  'hcltech.com': 'www.hcltech.com',
  'infosys.com': 'www.infosys.com',
  'wipro.com': 'www.wipro.com',
  'accenture.com': 'www.accenture.com',
  'cognizant.com': 'www.cognizant.com',
  'capgemini.com': 'www.capgemini.com',
};

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Renders real company logo inside a sculpted warm-porcelain clay badge,
 * falling back cleanly to a geometric brand mark when tiny/generic/offline.
 */
export function CompanyAbstractMark({
  company,
  domain,
  size = 42,
}: {
  company: string;
  domain?: string;
  size?: number;
}) {
  const rawDomain = domain?.trim().toLowerCase();
  const resolvedDomain = rawDomain ? LOGO_DOMAIN_ALIASES[rawDomain] || rawDomain : undefined;
  const [tier, setTier] = useState<'google' | 'ddg' | 'svg'>(resolvedDomain ? 'google' : 'svg');

  const hash = hashString(company || 'Pulse');
  const [primary, secondary] = PALETTES[hash % PALETTES.length];
  const initial = (company || 'P').trim().charAt(0).toUpperCase();

  if (resolvedDomain && tier !== 'svg') {
    const src =
      tier === 'google'
        ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(resolvedDomain)}&sz=128`
        : `https://icons.duckduckgo.com/ip3/${encodeURIComponent(resolvedDomain)}.ico`;

    return (
      <div
        style={{
          width: size,
          height: size,
          borderRadius: 15,
          background: 'linear-gradient(145deg, #ffffff, #f2ebe1)',
          border: '1px solid rgba(20, 18, 17, 0.08)',
          boxShadow:
            'inset 0 2px 3px rgba(255, 255, 255, 0.95), inset 0 -3px 5px rgba(200, 186, 168, 0.4), 0 8px 16px -6px rgba(20, 18, 17, 0.16)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <img
          src={src}
          alt={`${company} logo`}
          width={Math.round(size * 0.68)}
          height={Math.round(size * 0.68)}
          loading="lazy"
          style={{ objectFit: 'contain', display: 'block' }}
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth <= 16) {
              setTier(tier === 'google' ? 'ddg' : 'svg');
            }
          }}
          onError={() => setTier(tier === 'google' ? 'ddg' : 'svg')}
        />
      </div>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={`cg-${hash}`} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={primary} />
          <stop offset="100%" stopColor={secondary} />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="38" height="38" rx="13" fill={`url(#cg-${hash})`} stroke="rgba(255,255,255,0.22)" />
      <text
        x="20"
        y="25.5"
        textAnchor="middle"
        fill="#FAF6EF"
        fontSize="17"
        fontWeight="800"
        fontFamily="Plus Jakarta Sans, sans-serif"
      >
        {initial}
      </text>
    </svg>
  );
}

export function PlatformMark({ platform }: { platform: JobPlatform }) {
  const styles: Record<JobPlatform, { bg: string; color: string; pillBg: string; pillColor: string; glyph: string }> = {
    'Direct ATS': { bg: '#f4ece1', color: '#141211', pillBg: '#141211', pillColor: '#faf6ef', glyph: '✦' },
    'Y Combinator': { bg: '#fbe7dc', color: '#9a2a12', pillBg: '#b2281e', pillColor: '#fffaf7', glyph: 'Y' },
    RemoteOK: { bg: '#fae2df', color: '#8f1b13', pillBg: '#b2281e', pillColor: '#fffaf7', glyph: 'R' },
    WeWorkRemotely: { bg: '#fae2df', color: '#8f1b13', pillBg: '#141211', pillColor: '#faf6ef', glyph: 'W' },
    Remotive: { bg: '#e4f2e8', color: '#146c3e', pillBg: '#146c3e', pillColor: '#ffffff', glyph: 'Re' },
    Himalayas: { bg: '#ece6dd', color: '#2b2624', pillBg: '#2b2624', pillColor: '#faf6ef', glyph: 'H' },
    Jobicy: { bg: '#f3ece2', color: '#38322f', pillBg: '#141211', pillColor: '#faf6ef', glyph: 'J' },
    Arbeitnow: { bg: '#f2eae0', color: '#38322f', pillBg: '#2b2624', pillColor: '#faf6ef', glyph: 'A' },
    LinkedIn: { bg: '#ece7e1', color: '#141211', pillBg: '#141211', pillColor: '#faf6ef', glyph: 'in' },
    Shine: { bg: '#f7e5e1', color: '#8f1b13', pillBg: '#9f1f16', pillColor: '#fffaf7', glyph: 'S' },
    Naukri: { bg: '#fae2dc', color: '#8f1b13', pillBg: '#b2281e', pillColor: '#fffaf7', glyph: 'N' },
    Glassdoor: { bg: '#e4f2e8', color: '#146c3e', pillBg: '#146c3e', pillColor: '#ffffff', glyph: 'G' },
    Indeed: { bg: '#ece7e1', color: '#141211', pillBg: '#141211', pillColor: '#faf6ef', glyph: 'i' },
    'Custom Feed': { bg: '#f3ece2', color: '#38322f', pillBg: '#7f1710', pillColor: '#fffaf7', glyph: '⚡' },
  };
  const s = styles[platform] || styles['Direct ATS'];

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '5px',
        padding: '3px 8px 3px 3px',
        borderRadius: '999px',
        background: s.bg,
        color: s.color,
        fontSize: '0.68rem',
        fontWeight: 700,
        border: '1px solid rgba(20, 18, 17, 0.08)',
        boxShadow: 'inset 0 1px 2px rgba(255, 255, 255, 0.8), inset 0 -1px 3px rgba(0, 0, 0, 0.06)',
        flexShrink: 0,
      }}
    >
      <span
        style={{
          width: 16,
          height: 16,
          borderRadius: '50%',
          background: s.pillBg,
          color: s.pillColor,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.6rem',
          fontWeight: 800,
        }}
      >
        {s.glyph}
      </span>
      {platform}
    </span>
  );
}
