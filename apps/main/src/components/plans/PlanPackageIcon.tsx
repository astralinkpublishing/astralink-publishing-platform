import type { ReactNode } from 'react';

/** Dedicated celestial symbols from the approved Astralink pricing concept.
 * Existing AstralIcon assets and their visual system are intentionally untouched.
 */
export function PlanPackageIcon({ planId, size = 42, className = '', tone = 'light' }: {
  planId: string;
  size?: number;
  className?: string;
  tone?: 'light' | 'dark';
}) {
  const navy = tone === 'dark' ? '#F8F6F1' : '#0A2A66';
  const copper = tone === 'dark' ? '#E99E65' : '#CE6C2F';
  let symbol: ReactNode;
  switch (planId) {
    case 'starlite':
      symbol = <path d="M40 10Q43 35 70 40Q43 44 40 70Q35 44 10 40Q35 35 40 10Z" fill={navy} />;
      break;
    case 'nova':
      symbol = <>
        {[0, 45, 90, 135].map((angle) => <path key={angle} d="M40 8V72" stroke={copper} strokeWidth="2.4" strokeLinecap="round" transform={`rotate(${angle} 40 40)`} />)}
        <circle cx="40" cy="40" r="9" fill={navy} />
      </>;
      break;
    case 'orbit':
      symbol = <>
        <circle cx="40" cy="40" r="11" stroke={navy} strokeWidth="2" fill="none" />
        <ellipse cx="40" cy="40" rx="32" ry="13" transform="rotate(-35 40 40)" stroke={navy} strokeWidth="1.8" fill="none" />
        <circle cx="63" cy="20" r="4" fill={copper} />
      </>;
      break;
    case 'galaxy':
      symbol = <>
        {[0, 45, 90, 135].map((angle) => <ellipse key={angle} cx="40" cy="40" rx="31" ry="9" transform={`rotate(${angle} 40 40)`} stroke={navy} strokeWidth="1.4" fill="none" />)}
        <circle cx="40" cy="40" r="4" fill={copper} />
      </>;
      break;
    case 'infinity':
      symbol = <path d="M40 40C19 4 -4 33 13 53C33 77 50 11 66 25C91 48 60 77 40 40Z" fill="none" stroke={navy} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />;
      break;
    case 'sandbox-zero':
    case 'internal_test_v1':
      symbol = <>
        <circle cx="40" cy="40" r="24" stroke={navy} strokeWidth="1.9" strokeDasharray="5 4" fill="none" />
        <path d="M40 16L45 35L64 40L45 45L40 64L35 45L16 40L35 35Z" fill={navy} />
        <circle cx="40" cy="40" r="5" fill={copper} />
      </>;
      break;
    default:
      symbol = <circle cx="40" cy="40" r="20" stroke={navy} strokeWidth="2" fill="none" />;
  }
  return <svg viewBox="0 0 80 80" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true" focusable="false">{symbol}</svg>;
}
