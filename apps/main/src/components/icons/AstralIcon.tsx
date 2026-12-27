import React, { useId } from 'react';

export type AstralIconName =
  // Publishing Services
  | 'cover-design'
  | 'interior-typesetting'
  | 'isbn-barcode'
  | 'ebook-publishing'
  | 'paperback-ebook'
  | 'distribution'
  | 'launch-promotion'
  // Trust, Rights & Benefits
  | 'copyright'
  | 'proof-approval'
  | 'royalty-tracking'
  | 'transparent-pricing'
  | 'timeline'
  | 'quality-craft'
  | 'editorial-desk'
  | 'author-support'
  // Domain, Sections & Features
  | 'home'
  | 'plan-finder'
  | 'calculator'
  | 'authors'
  | 'bookstore'
  | 'publish-book'
  | 'faq'
  // Contact & Confirmation
  | 'whatsapp'
  | 'phone'
  | 'email'
  | 'location-pin'
  | 'confirmed-seal';

export interface AstralIconProps {
  name: AstralIconName;
  /** Default optical size in pixels (overridable via Tailwind w-* / h-* classes). */
  size?: number;
  className?: string;
  /** Accessible label for standalone meaningful icons; when omitted, icon is treated as decorative. */
  label?: string;
  decorative?: boolean;
}

/**
 * Centralized custom multicolor filled SVG icon system for Astralink Publishing.
 * Styled strictly with the official Astralink brand colour palette:
 * Astralink Navy (#0A2A66), Signature Copper (#CE6C2F / #AD5528 / #E99E65),
 * Muted Slate Navy (#53647C), Icy Blue (#E2EAF5), Soft Champagne (#F4DDC5), and Pure White (#FFFFFF).
 */
export const AstralIcon: React.FC<AstralIconProps> = ({
  name,
  size = 28,
  className = '',
  label,
  decorative,
}) => {
  const rawId = useId();
  const uid = rawId.replace(/:/g, '');
  const isDecorative = decorative ?? !label;

  const gNavy = `astral-navy-${uid}`;
  const gCoral = `astral-coral-${uid}`;
  const gGold = `astral-gold-${uid}`;
  const gGreen = `astral-green-${uid}`;

  const svgProps: React.SVGProps<SVGSVGElement> = {
    viewBox: '0 0 28 28',
    width: size,
    height: size,
    className: `shrink-0 ${className}`.trim(),
    ...(isDecorative
      ? { 'aria-hidden': true, focusable: false }
      : { role: 'img', 'aria-label': label }),
  };

  const renderSharedDefs = () => (
    <defs>
      <linearGradient id={gNavy} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#163F8A" />
        <stop offset="100%" stopColor="#0A2A66" />
      </linearGradient>
      <linearGradient id={gCoral} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#AD5528" />
        <stop offset="25%" stopColor="#CE6C2F" />
        <stop offset="50%" stopColor="#E99E65" />
        <stop offset="75%" stopColor="#CE6C2F" />
        <stop offset="100%" stopColor="#AD5528" />
      </linearGradient>
      <linearGradient id={gGold} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#F4DDC5" />
        <stop offset="52%" stopColor="#E99E65" />
        <stop offset="100%" stopColor="#CE6C2F" />
      </linearGradient>
      <linearGradient id={gGreen} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#E99E65" />
        <stop offset="50%" stopColor="#CE6C2F" />
        <stop offset="100%" stopColor="#AD5528" />
      </linearGradient>
    </defs>
  );

  switch (name) {
    case 'home': {
      const homeRoof = 'astral-home-roof-' + uid;
      const homeWall = 'astral-home-wall-' + uid;
      return (
        <svg {...svgProps}>
      <defs>
        <linearGradient id={homeRoof} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#E99E65" />
          <stop offset="100%" stopColor="#AD5528" />
        </linearGradient>
        <linearGradient id={homeWall} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#163F8A" />
          <stop offset="100%" stopColor="#0A2A66" />
        </linearGradient>
      </defs>
      {/* House body */}
      <path
        d="M5.5 12.2L14 5.2l8.5 7v10.3a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V12.2z"
        fill={`url(#${homeWall})`}
      />
      {/* Warm coral roof overhang */}
      <path
        d="M3.2 12.6L13.1 4.2a1.4 1.4 0 0 1 1.8 0l9.9 8.4a1.1 1.1 0 0 1-.7 1.95h-1.8L14 7.5 5.7 14.55H3.9a1.1 1.1 0 0 1-.7-1.95z"
        fill={`url(#${homeRoof})`}
      />
      {/* Warm cream arched doorway */}
      <path
        d="M11.2 24.5v-5.7a2.8 2.8 0 0 1 5.6 0v5.7h-5.6z"
        fill="#F4DDC5"
      />
      <circle cx="15.3" cy="20.4" r="0.8" fill="#0A2A66" />
        </svg>
      );
    }

    /* ─── PUBLISHING SERVICES ─────────────────────────────────────────── */

    case 'cover-design':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Back print page layer */}
          <rect x="7" y="3.2" width="16" height="20" rx="2.8" fill="#F4DDC5" />
          {/* Main hardcover jacket */}
          <rect x="4.5" y="5" width="16.5" height="20" rx="2.8" fill={`url(#${gNavy})`} />
          {/* Coral spine strip */}
          <path
            d="M4.5 7.8A2.8 2.8 0 0 1 7.3 5H9v20H7.3a2.8 2.8 0 0 1-2.8-2.8V7.8z"
            fill={`url(#${gCoral})`}
          />
          {/* Cover title frame */}
          <rect x="11.2" y="8.2" width="7.4" height="2" rx="1" fill="#E2EAF5" />
          <rect x="11.2" y="11.4" width="5.2" height="1.5" rx="0.75" fill="#E2EAF5" opacity="0.65" />
          {/* Warm gold editorial emblem on jacket */}
          <circle cx="15" cy="18.2" r="3.2" fill={`url(#${gGold})`} />
          <path d="M15 16.2l.8 1.5 1.5.5-1.5.5-.8 1.5-.8-1.5-1.5-.5 1.5-.5.8-1.5z" fill="#0A2A66" />
          {/* Coral color swatch corner dot */}
          <circle cx="21.2" cy="8.2" r="3.4" fill={`url(#${gCoral})`} stroke="#FFFFFF" strokeWidth="1.4" />
        </svg>
      );

    case 'interior-typesetting':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Hardcover book base */}
          <rect x="2.6" y="5.6" width="22.8" height="17.8" rx="3" fill={`url(#${gNavy})`} />
          {/* Left open page */}
          <path
            d="M4.8 7.5h7.6c.9 0 1.6.7 1.6 1.6v12.2c-.8-.6-1.9-.9-3.1-.9H4.8V7.5z"
            fill="#FFFFFF"
          />
          {/* Right open page */}
          <path
            d="M23.2 7.5h-7.6c-.9 0-1.6.7-1.6 1.6v12.2c.8-.6 1.9-.9 3.1-.9h6.1V7.5z"
            fill="#E2EAF5"
          />
          {/* Coral drop-cap block on left page */}
          <rect x="6.3" y="9.5" width="3" height="3" rx="0.8" fill={`url(#${gCoral})`} />
          <rect x="10.2" y="9.7" width="2.2" height="1.2" rx="0.6" fill="#0A2A66" opacity="0.75" />
          <rect x="10.2" y="11.6" width="2.2" height="1.2" rx="0.6" fill="#0A2A66" opacity="0.55" />
          <rect x="6.3" y="14" width="6.1" height="1.2" rx="0.6" fill="#0A2A66" opacity="0.65" />
          <rect x="6.3" y="16.4" width="5" height="1.2" rx="0.6" fill="#0A2A66" opacity="0.45" />
          {/* Right page balanced lines */}
          <rect x="15.8" y="9.7" width="5.8" height="1.2" rx="0.6" fill="#0A2A66" opacity="0.75" />
          <rect x="15.8" y="12" width="5.8" height="1.2" rx="0.6" fill="#0A2A66" opacity="0.6" />
          <rect x="15.8" y="14.3" width="4.4" height="1.2" rx="0.6" fill="#0A2A66" opacity="0.5" />
          <rect x="15.8" y="16.6" width="5.2" height="1.2" rx="0.6" fill="#0A2A66" opacity="0.4" />
          {/* Golden reading ribbon */}
          <path d="M18.6 5.6h3v5.4l-1.5-1.1-1.5 1.1V5.6z" fill={`url(#${gGold})`} />
        </svg>
      );

    case 'isbn-barcode':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Official registration card */}
          <rect x="3" y="4.8" width="22" height="18.4" rx="3.2" fill={`url(#${gNavy})`} />
          {/* Top Coral registry header band */}
          <path
            d="M3 8A3.2 3.2 0 0 1 6.2 4.8h15.6A3.2 3.2 0 0 1 25 8v2.2H3V8z"
            fill={`url(#${gCoral})`}
          />
          {/* Crisp cream barcode plate */}
          <rect x="5.4" y="12" width="14.2" height="8.6" rx="1.6" fill="#FFFFFF" />
          {/* Geometric barcode bars */}
          <rect x="7" y="13.5" width="1.5" height="5.6" rx="0.5" fill="#0A2A66" />
          <rect x="9.3" y="13.5" width="0.9" height="5.6" rx="0.4" fill="#0A2A66" />
          <rect x="11" y="13.5" width="2" height="5.6" rx="0.5" fill="#0A2A66" />
          <rect x="13.8" y="13.5" width="1" height="5.6" rx="0.4" fill="#0A2A66" />
          <rect x="15.6" y="13.5" width="1.5" height="5.6" rx="0.5" fill="#0A2A66" />
          <rect x="17.8" y="13.5" width="0.8" height="5.6" rx="0.4" fill="#0A2A66" />
          {/* Official golden verified seal */}
          <circle cx="21.4" cy="19.6" r="4.6" fill={`url(#${gGold})`} stroke="#FFFFFF" strokeWidth="1.4" />
          <path
            d="M19.5 19.7l1.3 1.3 2.5-2.7"
            fill="none"
            stroke="#0A2A66"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'ebook-publishing':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Sleek e-reader tablet body */}
          <rect x="5.2" y="2.8" width="17.6" height="22.4" rx="3.2" fill={`url(#${gNavy})`} />
          {/* Luminous warm cream screen */}
          <rect x="7.4" y="5.2" width="13.2" height="16.2" rx="1.6" fill="#FFFFFF" />
          {/* Coral header bar inside e-reader */}
          <rect x="9" y="7.2" width="6.5" height="2" rx="1" fill={`url(#${gCoral})`} />
          {/* Clean readable lines */}
          <rect x="9" y="10.8" width="10" height="1.4" rx="0.7" fill="#0A2A66" opacity="0.78" />
          <rect x="9" y="13.4" width="9" height="1.4" rx="0.7" fill="#0A2A66" opacity="0.58" />
          <rect x="9" y="16" width="7.2" height="1.4" rx="0.7" fill="#0A2A66" opacity="0.42" />
          {/* Bottom navigation pill */}
          <rect x="12.2" y="22.7" width="3.6" height="1.2" rx="0.6" fill="#E2EAF5" opacity="0.7" />
          {/* Warm gold digital badge */}
          <circle cx="21" cy="7.2" r="3.8" fill={`url(#${gGold})`} stroke="#FFFFFF" strokeWidth="1.3" />
          <path
            d="M21 5.4v3.6M19.2 7.2h3.6"
            stroke="#0A2A66"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'paperback-ebook':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Back paperback volume */}
          <rect x="3.2" y="4" width="14.5" height="19.5" rx="2.8" fill={`url(#${gNavy})`} />
          {/* Coral paperback spine */}
          <path
            d="M3.2 6.8A2.8 2.8 0 0 1 6 4h1.6v19.5H6a2.8 2.8 0 0 1-2.8-2.8V6.8z"
            fill={`url(#${gCoral})`}
          />
          <rect x="9.5" y="7.5" width="5.8" height="1.7" rx="0.85" fill="#E2EAF5" />
          <rect x="9.5" y="10.5" width="4.2" height="1.4" rx="0.7" fill="#E2EAF5" opacity="0.65" />
          {/* Front overlapping digital edition card */}
          <rect
            x="13.2"
            y="9.2"
            width="11.6"
            height="15.4"
            rx="2.6"
            fill={`url(#${gGold})`}
            stroke="#FFFFFF"
            strokeWidth="1.4"
          />
          <rect x="15.2" y="11.4" width="7.6" height="9.4" rx="1.2" fill="#FFFFFF" />
          <rect x="16.5" y="13.2" width="5" height="1.3" rx="0.65" fill={`url(#${gCoral})`} />
          <rect x="16.5" y="15.7" width="5" height="1.1" rx="0.55" fill="#0A2A66" opacity="0.7" />
          <rect x="16.5" y="17.8" width="3.8" height="1.1" rx="0.55" fill="#0A2A66" opacity="0.45" />
          <circle cx="19" cy="22.6" r="0.85" fill="#0A2A66" />
        </svg>
      );

    case 'distribution':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Deep Oxford Navy globe */}
          <circle cx="14" cy="14" r="10.6" fill={`url(#${gNavy})`} />
          {/* Warm cream latitude & longitude arcs */}
          <ellipse
            cx="14"
            cy="14"
            rx="4.8"
            ry="10.2"
            fill="none"
            stroke="#E2EAF5"
            strokeWidth="1.2"
            strokeOpacity="0.65"
          />
          <path
            d="M4.2 11h19.6M4.2 17h19.6"
            fill="none"
            stroke="#E2EAF5"
            strokeWidth="1.2"
            strokeOpacity="0.55"
          />
          {/* Golden distribution orbit arc */}
          <path
            d="M4.5 18.8C8.2 21.8 19.2 18.6 23.6 9.4"
            fill="none"
            stroke={`url(#${gGold})`}
            strokeWidth="2"
            strokeLinecap="round"
          />
          {/* Coral marketplace node pins */}
          <circle cx="20.6" cy="8.4" r="3.2" fill={`url(#${gCoral})`} stroke="#FFFFFF" strokeWidth="1.3" />
          <circle cx="8.2" cy="18.2" r="2.5" fill={`url(#${gGold})`} stroke="#FFFFFF" strokeWidth="1.1" />
        </svg>
      );

    case 'launch-promotion':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Megaphone body */}
          <path
            d="M5.5 12.2h4.2l9.6-5.2a1.3 1.3 0 0 1 1.9 1.15v11.7a1.3 1.3 0 0 1-1.9 1.15l-9.6-5.2H5.5a2.1 2.1 0 0 1-2.1-2.1v-1.4a2.1 2.1 0 0 1 2.1-2.1z"
            fill={`url(#${gNavy})`}
          />
          {/* Coral sound cone rim */}
          <rect x="19" y="6.2" width="3.2" height="15.6" rx="1.6" fill={`url(#${gCoral})`} />
          {/* Grip handle */}
          <path
            d="M7.6 17.4l1.5 5.3a1.3 1.3 0 0 0 1.25.95h1.1a1.2 1.2 0 0 0 1.15-1.55l-1.2-4.2"
            fill={`url(#${gGold})`}
          />
          {/* Warm gold broadcast rays */}
          <path
            d="M24 10.6l1.7-1.1M24.2 14h2M24 17.4l1.7 1.1"
            stroke={`url(#${gGold})`}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );

    /* ─── TRUST, RIGHTS & BENEFITS ────────────────────────────────────── */

    case 'copyright':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Royal shield crest */}
          <path
            d="M14 2.8L4.8 6.4v6.7c0 5.6 3.8 9.9 9.2 11.7 5.4-1.8 9.2-6.1 9.2-11.7V6.4L14 2.8z"
            fill={`url(#${gNavy})`}
          />
          {/* Subtle coral inner trim */}
          <path
            d="M14 4.6L6.6 7.5v5.4c0 4.5 3 8 7.4 9.5 4.4-1.5 7.4-5 7.4-9.5V7.5L14 4.6z"
            fill="none"
            stroke="#E99E65"
            strokeWidth="0.95"
            strokeOpacity="0.6"
          />
          {/* Golden copyright medallion */}
          <circle cx="14" cy="13.4" r="4.8" fill={`url(#${gGold})`} />
          <path
            d="M15.8 11.8a2.5 2.5 0 1 0 0 3.2"
            fill="none"
            stroke="#0A2A66"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          {/* Coral verified seal badge */}
          <circle cx="21.4" cy="20.4" r="4.2" fill={`url(#${gCoral})`} stroke="#FFFFFF" strokeWidth="1.4" />
          <path
            d="M19.7 20.5l1.15 1.15 2.3-2.4"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'proof-approval':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Soft gold back proof page */}
          <rect x="7.4" y="3.2" width="15.2" height="19.2" rx="2.8" fill="#F4DDC5" />
          {/* Main proof sheet */}
          <rect x="4.2" y="5.2" width="16.4" height="19.6" rx="2.8" fill={`url(#${gNavy})`} />
          {/* Cream interior proof area */}
          <rect x="6.2" y="7.4" width="12.4" height="15" rx="1.5" fill="#FFFFFF" />
          {/* Header & text bars */}
          <rect x="7.8" y="9.4" width="6.2" height="1.7" rx="0.85" fill={`url(#${gCoral})`} />
          <rect x="7.8" y="12.4" width="9" height="1.3" rx="0.65" fill="#0A2A66" opacity="0.72" />
          <rect x="7.8" y="14.9" width="8" height="1.3" rx="0.65" fill="#0A2A66" opacity="0.52" />
          <rect x="7.8" y="17.4" width="5.5" height="1.3" rx="0.65" fill="#0A2A66" opacity="0.38" />
          {/* Golden wax sign-off seal */}
          <circle cx="20.6" cy="19.8" r="4.9" fill={`url(#${gCoral})`} stroke="#FFFFFF" strokeWidth="1.5" />
          <path
            d="M18.6 19.9l1.35 1.35 2.7-2.9"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'royalty-tracking':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Navy ledger card */}
          <rect x="3" y="4" width="21.5" height="20" rx="3.4" fill={`url(#${gNavy})`} />
          {/* Crisp baseline */}
          <rect x="6" y="19.6" width="14.5" height="1.4" rx="0.7" fill="#E2EAF5" opacity="0.45" />
          {/* Rising editorial royalty bars */}
          <rect x="6.4" y="14.6" width="3.2" height="4.4" rx="1" fill="#E2EAF5" />
          <rect x="11.2" y="11.4" width="3.2" height="7.6" rx="1" fill={`url(#${gGold})`} />
          <rect x="16" y="8" width="3.2" height="11" rx="1" fill={`url(#${gCoral})`} />
          {/* Golden coin badge */}
          <circle cx="21.4" cy="7.4" r="4.3" fill={`url(#${gGold})`} stroke="#FFFFFF" strokeWidth="1.4" />
          <path
            d="M20 6h2.8M20 7.4h2.5M20.2 6c.9 0 1.4.45 1.4 1.2s-.5 1.2-1.4 1.2l1.8 1.5"
            fill="none"
            stroke="#0A2A66"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'transparent-pricing':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Back stacked soft gold sheet */}
          <rect x="6.5" y="3.2" width="16" height="18.2" rx="3" fill="#F4DDC5" />
          {/* Front pricing ledger */}
          <rect x="4" y="6.2" width="17.2" height="18.4" rx="3.2" fill={`url(#${gNavy})`} />
          {/* Coral top band */}
          <path
            d="M4 9.4A3.2 3.2 0 0 1 7.2 6.2h10.8a3.2 3.2 0 0 1 3.2 3.2v2.1H4V9.4z"
            fill={`url(#${gCoral})`}
          />
          {/* Clean itemized rows */}
          <rect x="6.8" y="14" width="8.2" height="1.6" rx="0.8" fill="#E2EAF5" />
          <rect x="6.8" y="17.2" width="6.4" height="1.5" rx="0.75" fill="#E2EAF5" opacity="0.7" />
          <rect x="6.8" y="20.2" width="4.8" height="1.4" rx="0.7" fill="#E2EAF5" opacity="0.45" />
          {/* Warm gold clarity badge */}
          <circle cx="20.6" cy="19.6" r="4.8" fill={`url(#${gGold})`} stroke="#FFFFFF" strokeWidth="1.4" />
          <path
            d="M18.6 19.7l1.35 1.35 2.65-2.85"
            fill="none"
            stroke="#0A2A66"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'timeline':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Oxford Navy editorial clock casing */}
          <circle cx="14" cy="14.4" r="10.4" fill={`url(#${gNavy})`} />
          {/* Top crown button */}
          <rect x="11.6" y="2.2" width="4.8" height="2.4" rx="1.1" fill={`url(#${gGold})`} />
          {/* Warm cream dial */}
          <circle cx="14" cy="14.4" r="7.4" fill="#FFFFFF" />
          {/* Hour ticks */}
          <circle cx="14" cy="9" r="0.85" fill="#0A2A66" opacity="0.45" />
          <circle cx="19.4" cy="14.4" r="0.85" fill="#0A2A66" opacity="0.45" />
          <circle cx="14" cy="19.8" r="0.85" fill="#0A2A66" opacity="0.45" />
          <circle cx="8.6" cy="14.4" r="0.85" fill="#0A2A66" opacity="0.45" />
          {/* Navy & Coral clock hands */}
          <path
            d="M14 14.4V10.4"
            stroke="#0A2A66"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M14 14.4l3.6 2.1"
            stroke={`url(#${gCoral})`}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="14" cy="14.4" r="1.5" fill={`url(#${gGold})`} />
        </svg>
      );

    case 'quality-craft':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Editorial folio base */}
          <rect x="3.4" y="4.2" width="18" height="20.4" rx="3" fill={`url(#${gNavy})`} />
          <rect x="5.8" y="6.6" width="13.2" height="15.6" rx="1.6" fill="#FFFFFF" />
          {/* Typeset header & lines */}
          <rect x="7.6" y="9" width="7.2" height="1.7" rx="0.85" fill={`url(#${gCoral})`} />
          <rect x="7.6" y="12.2" width="9.4" height="1.3" rx="0.65" fill="#0A2A66" opacity="0.7" />
          <rect x="7.6" y="14.7" width="8.2" height="1.3" rx="0.65" fill="#0A2A66" opacity="0.5" />
          <rect x="7.6" y="17.2" width="6" height="1.3" rx="0.65" fill="#0A2A66" opacity="0.35" />
          {/* Golden literary craft ribbon medallion */}
          <path d="M18.8 19.8v6l2.2-1.4 2.2 1.4v-6h-4.4z" fill={`url(#${gCoral})`} />
          <circle cx="21" cy="17.8" r="4.5" fill={`url(#${gGold})`} stroke="#FFFFFF" strokeWidth="1.4" />
          <path
            d="M21 15.6l.65 1.35 1.5.22-1.08 1.05.26 1.48L21 19l-1.33.7.26-1.48-1.08-1.05 1.5-.22L21 15.6z"
            fill="#0A2A66"
          />
        </svg>
      );

    case 'editorial-desk':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Open cream editorial notebook */}
          <rect x="3.5" y="4.8" width="17.5" height="20" rx="3" fill={`url(#${gNavy})`} />
          <path
            d="M3.5 7.8A3 3 0 0 1 6.5 4.8h1.8v20H6.5a3 3 0 0 1-3-3v-14z"
            fill={`url(#${gCoral})`}
          />
          <rect x="10.4" y="8.2" width="7.8" height="1.6" rx="0.8" fill="#E2EAF5" />
          <rect x="10.4" y="11.4" width="6.5" height="1.4" rx="0.7" fill="#E2EAF5" opacity="0.65" />
          <rect x="10.4" y="14.4" width="5" height="1.4" rx="0.7" fill="#E2EAF5" opacity="0.45" />
          {/* Golden fountain pen nib overlapping diagonally */}
          <path
            d="M24.2 5.4a2.2 2.2 0 0 0-3.1 0l-6.7 6.7-1.2 4.3 4.3-1.2 6.7-6.7a2.2 2.2 0 0 0 0-3.1z"
            fill={`url(#${gGold})`}
            stroke="#FFFFFF"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <circle cx="17.4" cy="12.2" r="1" fill="#0A2A66" />
        </svg>
      );

    case 'author-support':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Oxford Navy main conversation card */}
          <path
            d="M4.2 6.6A3.2 3.2 0 0 1 7.4 3.4h13.2a3.2 3.2 0 0 1 3.2 3.2v9.8a3.2 3.2 0 0 1-3.2 3.2H11.8l-5.2 4v-4h-.2a2.2 2.2 0 0 1-2.2-2.2V6.6z"
            fill={`url(#${gNavy})`}
          />
          {/* Warm cream message lines */}
          <rect x="8.2" y="8.4" width="11.6" height="1.8" rx="0.9" fill="#FFFFFF" />
          <rect x="8.2" y="12.2" width="8.2" height="1.6" rx="0.8" fill="#E2EAF5" opacity="0.72" />
          {/* Coral care badge */}
          <circle cx="21.2" cy="19.6" r="4.6" fill={`url(#${gCoral})`} stroke="#FFFFFF" strokeWidth="1.4" />
          <path
            d="M21.2 17.5v4.2M19.1 19.6h4.2"
            stroke="#FFFFFF"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      );

    /* ─── DOMAIN, SECTIONS & FEATURES ─────────────────────────────────── */

    case 'plan-finder':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Oxford Navy compass body */}
          <circle cx="14" cy="14" r="10.8" fill={`url(#${gNavy})`} />
          {/* Warm cream inner ring */}
          <circle cx="14" cy="14" r="8" fill="#FFFFFF" />
          {/* Cardinal gold accents */}
          <circle cx="14" cy="8" r="0.95" fill={`url(#${gGold})`} />
          <circle cx="20" cy="14" r="0.95" fill="#0A2A66" opacity="0.4" />
          <circle cx="14" cy="20" r="0.95" fill="#0A2A66" opacity="0.4" />
          <circle cx="8" cy="14" r="0.95" fill="#0A2A66" opacity="0.4" />
          {/* Coral North needle + Navy South needle */}
          <path d="M18.6 9.4l-2.6 6.6-2-2 4.6-4.6z" fill={`url(#${gCoral})`} />
          <path d="M9.4 18.6l2.6-6.6 2 2-4.6 4.6z" fill={`url(#${gNavy})`} />
          <circle cx="14" cy="14" r="1.6" fill={`url(#${gGold})`} />
        </svg>
      );

    case 'calculator':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Oxford Navy calculator chassis */}
          <rect x="4.8" y="2.8" width="18.4" height="22.4" rx="3.4" fill={`url(#${gNavy})`} />
          {/* Warm gold display window */}
          <rect x="7.4" y="5.4" width="13.2" height="5.2" rx="1.4" fill="#F4DDC5" />
          <rect x="14.2" y="7.2" width="4.8" height="1.6" rx="0.8" fill="#0A2A66" />
          {/* Keypad grid */}
          <rect x="7.4" y="12.6" width="3.4" height="3.2" rx="1" fill="#E2EAF5" />
          <rect x="12.3" y="12.6" width="3.4" height="3.2" rx="1" fill="#E2EAF5" />
          <rect x="7.4" y="17.4" width="3.4" height="3.2" rx="1" fill="#E2EAF5" opacity="0.8" />
          <rect x="12.3" y="17.4" width="3.4" height="3.2" rx="1" fill="#E2EAF5" opacity="0.8" />
          {/* Tall coral equals key */}
          <rect x="17.2" y="12.6" width="3.4" height="8" rx="1.1" fill={`url(#${gCoral})`} />
        </svg>
      );

    case 'authors':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Warm gold author portrait circle */}
          <circle cx="13.2" cy="9.2" r="4.6" fill={`url(#${gGold})`} />
          {/* Oxford Navy editorial shoulders */}
          <path
            d="M4.6 23.2c0-4.6 3.8-7.8 8.6-7.8s8.6 3.2 8.6 7.8a1.6 1.6 0 0 1-1.6 1.6H6.2a1.6 1.6 0 0 1-1.6-1.6z"
            fill={`url(#${gNavy})`}
          />
          {/* Coral literary laurel badge */}
          <circle cx="21.4" cy="19.8" r="4.5" fill={`url(#${gCoral})`} stroke="#FFFFFF" strokeWidth="1.4" />
          <path
            d="M21.4 17.6l.65 1.35 1.5.22-1.08 1.05.26 1.48-1.33-.7-1.33.7.26-1.48-1.08-1.05 1.5-.22.65-1.35z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'bookstore':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Three standing bookstore volumes matching MobileBottomNav DNA */}
          <rect x="3.2" y="4.8" width="6.2" height="19" rx="1.6" fill={`url(#${gNavy})`} />
          <rect x="4.5" y="7.6" width="3.6" height="1.4" rx="0.7" fill="#F4DDC5" />
          <rect x="4.5" y="19.6" width="3.6" height="1.4" rx="0.7" fill="#E2EAF5" opacity="0.65" />

          <rect x="10.9" y="7.2" width="6.2" height="16.6" rx="1.6" fill={`url(#${gCoral})`} />
          <rect x="12.2" y="10" width="3.6" height="1.4" rx="0.7" fill="#FFFFFF" />
          <rect x="12.2" y="19.6" width="3.6" height="1.4" rx="0.7" fill="#FFFFFF" opacity="0.7" />

          <rect x="18.6" y="4" width="6.2" height="19.8" rx="1.6" fill={`url(#${gGold})`} />
          <rect x="19.9" y="6.8" width="3.6" height="1.4" rx="0.7" fill="#0A2A66" />
          <rect x="19.9" y="19.6" width="3.6" height="1.4" rx="0.7" fill="#0A2A66" opacity="0.6" />
        </svg>
      );

    case 'publish-book':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Hardcover manuscript volume matching MobileBottomNav publish icon */}
          <rect x="4.4" y="3.8" width="17.2" height="20.2" rx="3.2" fill={`url(#${gCoral})`} />
          <path
            d="M4.4 7A3.2 3.2 0 0 1 7.6 3.8H9.6V24H7.6a3.2 3.2 0 0 1-3.2-3.2V7z"
            fill={`url(#${gNavy})`}
          />
          {/* Cream cover label */}
          <rect x="11.4" y="7.4" width="7.6" height="9.4" rx="1.5" fill="#FFFFFF" />
          <rect x="12.8" y="9.6" width="4.8" height="1.4" rx="0.7" fill="#0A2A66" />
          <rect x="12.8" y="12.2" width="3.6" height="1.2" rx="0.6" fill="#0A2A66" opacity="0.55" />
          {/* Golden launch seal */}
          <circle cx="21" cy="20.2" r="4.6" fill={`url(#${gGold})`} stroke="#FFFFFF" strokeWidth="1.4" />
          <path
            d="M21 18.2v4M19 20.2h4"
            stroke="#0A2A66"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'faq':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Navy backing offset shadow bubble */}
          <rect x="7" y="6.4" width="17.4" height="14.2" rx="3.2" fill={`url(#${gNavy})`} />
          {/* Primary Warm Gold speech bubble matching MobileBottomNav FAQ icon */}
          <path
            d="M3.6 6.8A3 3 0 0 1 6.6 3.8h12.6a3 3 0 0 1 3 3v9.2a3 3 0 0 1-3 3h-7.8L6.6 22.8V19h0a3 3 0 0 1-3-3V6.8z"
            fill={`url(#${gGold})`}
          />
          {/* Crisp Navy question mark */}
          <path
            d="M10.8 9.2a2.2 2.2 0 0 1 4.3.5c0 1.3-1.4 1.7-1.9 2.4-.2.3-.3.6-.3 1"
            fill="none"
            stroke="#0A2A66"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="12.9" cy="15.8" r="1.15" fill="#0A2A66" />
        </svg>
      );

    /* ─── CONTACT & CONFIRMATION ──────────────────────────────────────── */

    case 'whatsapp':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          <path
            fill={`url(#${gGreen})`}
            d="M14 2.6C7.7 2.6 2.6 7.6 2.6 13.8c0 2.1.6 4.1 1.6 5.8L2.8 25l5.6-1.4c1.7.9 3.6 1.4 5.6 1.4 6.3 0 11.4-5 11.4-11.2C25.4 7.6 20.3 2.6 14 2.6z"
          />
          <path
            fill="#FFFFFF"
            d="M19.3 16.6c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.7.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.4-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.4.1-.6.1-.1.3-.3.4-.5.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5-.1-.1-.7-1.6-.9-2.1-.2-.5-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.6-.1 1.7-.7 1.9-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.6-.3z"
          />
        </svg>
      );

    case 'phone':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          <rect x="3" y="3" width="22" height="22" rx="6.5" fill={`url(#${gNavy})`} />
          <path
            d="M16.2 8.2a4.6 4.6 0 0 1 3.6 3.6"
            fill="none"
            stroke={`url(#${gCoral})`}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M16.2 10.9a2 2 0 0 1 1 1"
            fill="none"
            stroke="#E99E65"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            fill="#FFFFFF"
            d="M19.8 17.6l-2.3-.7a1.2 1.2 0 0 0-1.2.3l-.9.9a9.1 9.1 0 0 1-4.5-4.5l.9-.9a1.2 1.2 0 0 0 .3-1.2l-.7-2.3a1.2 1.2 0 0 0-1.3-.8l-1.5.2a1.3 1.3 0 0 0-1.1 1.4c.5 5.4 4.8 9.7 10.2 10.2a1.3 1.3 0 0 0 1.4-1.1l.2-1.5a1.2 1.2 0 0 0-.5-1z"
          />
        </svg>
      );

    case 'email':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          <rect x="2.8" y="6" width="22.4" height="16" rx="3.8" fill={`url(#${gCoral})`} />
          <path
            d="M5.2 8.2L14 14.5l8.8-6.3"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M5.4 19.6l4.8-4.4M22.6 19.6l-4.8-4.4"
            stroke="#F4DDC5"
            strokeOpacity="0.45"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle
            cx="14"
            cy="14.6"
            r="2.7"
            fill={`url(#${gGold})`}
            stroke="#FFFFFF"
            strokeWidth="1.1"
          />
        </svg>
      );

    case 'location-pin':
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          {/* Folded 3-panel map scaled cleanly to 28x28 */}
          <path d="M3 10.1L9.2 7.9v15L3 25V10.1z" fill="#E2EAF5" />
          <path d="M9.2 7.9l8.8 2.7v15l-8.8-2.7v-15z" fill={`url(#${gGold})`} />
          <path d="M18 10.6l7-2.4v15l-7 2.4v-15z" fill={`url(#${gNavy})`} />
          {/* Subtle route dash */}
          <path
            d="M5.1 20c2.8-1.6 4.5-1.1 7.2.3 2.1 1.1 4.2.6 10.3-1.9"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeDasharray="1.8 2.1"
            strokeOpacity="0.88"
          />
          {/* Elevated Coral location pin */}
          <path
            fill={`url(#${gCoral})`}
            stroke="#FFFFFF"
            strokeWidth="1.2"
            d="M14 2.8c-3.2 0-5.9 2.5-5.9 5.7 0 3.9 4.7 8 5.4 8.6a.75.75 0 0 0 1 0c.7-.6 5.4-4.7 5.4-8.6 0-3.2-2.7-5.7-5.9-5.7z"
          />
          <circle cx="14" cy="8.4" r="2.1" fill="#FFFFFF" />
        </svg>
      );

    case 'confirmed-seal':
    default:
      return (
        <svg {...svgProps}>
          {renderSharedDefs()}
          <circle cx="14" cy="14" r="11.9" fill={`url(#${gNavy})`} />
          <circle
            cx="14"
            cy="14"
            r="9.8"
            fill="none"
            stroke={`url(#${gGold})`}
            strokeWidth="1.15"
            strokeOpacity="0.72"
          />
          <path
            d="M9.4 14.3l3.1 3.1 6.2-6.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
};
