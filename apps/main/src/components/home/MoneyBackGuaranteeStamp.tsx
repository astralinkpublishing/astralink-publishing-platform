import React, { useId } from 'react';

interface MoneyBackGuaranteeStampProps {
  className?: string;
  /** Compact variant optimizes typography and stroke weight for 28-36px inline icon usage. */
  compact?: boolean;
  /** Accessible label; when omitted, rendered as decorative (aria-hidden). */
  label?: string;
}

/**
 * Premium hexagonal metallic gold & Astralink navy ribbon SVG stamp
 * for the 15-Day 100% Money-Back Guarantee.
 */
export const MoneyBackGuaranteeStamp: React.FC<MoneyBackGuaranteeStampProps> = ({
  className = '',
  compact = false,
  label,
}) => {
  const uid = useId().replace(/:/g, '');
  const goldFaceId = `mbg-gold-face-${uid}`;
  const goldRimId = `mbg-gold-rim-${uid}`;
  const goldSheenId = `mbg-gold-sheen-${uid}`;
  const ribbonId = `mbg-ribbon-${uid}`;
  const ribbonFoldId = `mbg-ribbon-fold-${uid}`;

  const a11yProps = label
    ? ({ role: 'img', 'aria-label': label } as const)
    : ({ 'aria-hidden': true, focusable: false } as const);

  return (
    <svg
      viewBox="0 0 220 212"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      data-guarantee-stamp={compact ? 'compact' : 'full'}
      className={`shrink-0 select-none ${className}`.trim()}
      {...a11yProps}
    >
      <defs>
        {/* Brushed metallic champagne-gold shield surface */}
        <linearGradient id={goldFaceId} x1="30" y1="18" x2="190" y2="194" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D69537" />
          <stop offset="22%" stopColor="#F8DF8A" />
          <stop offset="44%" stopColor="#FFF2BC" />
          <stop offset="68%" stopColor="#E4A742" />
          <stop offset="88%" stopColor="#F5D379" />
          <stop offset="100%" stopColor="#B87320" />
        </linearGradient>

        {/* Outer beveled gold border */}
        <linearGradient id={goldRimId} x1="26" y1="12" x2="194" y2="200" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F7DC85" />
          <stop offset="35%" stopColor="#B87320" />
          <stop offset="65%" stopColor="#FFEFA8" />
          <stop offset="100%" stopColor="#9A5B14" />
        </linearGradient>

        {/* Subtle top diagonal specular highlight */}
        <linearGradient id={goldSheenId} x1="46" y1="22" x2="152" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.42" />
          <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>

        {/* Signature Astralink deep matte navy ribbon */}
        <linearGradient id={ribbonId} x1="8" y1="98" x2="212" y2="152" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0A2A66" />
          <stop offset="50%" stopColor="#163670" />
          <stop offset="100%" stopColor="#0D1B33" />
        </linearGradient>

        {/* Darker tucked ribbon under-folds */}
        <linearGradient id={ribbonFoldId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#071530" />
          <stop offset="100%" stopColor="#0A2A66" />
        </linearGradient>
      </defs>

      {/* Outer metallic gold hexagon (wide balanced flanks x=26..194) */}
      <polygon
        points="110,8 194,50 194,154 110,204 26,154 26,50"
        fill={`url(#${goldRimId})`}
      />

      {/* Inner brushed gold hexagon face */}
      <polygon
        points="110,16 187,54 187,150 110,196 33,150 33,54"
        fill={`url(#${goldFaceId})`}
      />

      {/* Fine engraved inner hairline frame (x=39..181 => 142px wide interior) */}
      <polygon
        points="110,22 181,58 181,147 110,190 39,147 39,58"
        fill="none"
        stroke="#8C5312"
        strokeWidth={compact ? 2.4 : 1.3}
        strokeOpacity="0.45"
      />

      {/* Subtle studio gloss reflection across upper left facet */}
      <polygon
        points="110,16 187,54 148,100 33,100 33,54"
        fill={`url(#${goldSheenId})`}
      />

      {/* Three top crest stars safely inset inside upper triangle */}
      <g fill="#0A2A66">
        <path d="M110 27.5l2.7 5.8 6.4.7-4.8 4.3 1.3 6.3-5.6-3.2-5.6 3.2 1.3-6.3-4.8-4.3 6.4-.7 2.7-5.8z" />
        <path d="M87 36.5l1.7 3.7 4.1.4-3.1 2.8.8 4-3.5-2-3.5 2 .8-4-3.1-2.8 4.1-.4 1.7-3.7z" />
        <path d="M133 36.5l1.7 3.7 4.1.4-3.1 2.8.8 4-3.5-2-3.5 2 .8-4-3.1-2.8 4.1-.4 1.7-3.7z" />
      </g>

      {/* Bold 100% headline numeral centered cleanly with generous side breathing room */}
      <text
        x="110"
        y={compact ? '88' : '87'}
        textAnchor="middle"
        fill="#0A2A66"
        fontFamily="'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif"
        fontWeight="700"
        fontSize={compact ? '42' : '41'}
        letterSpacing="-1.2"
      >
        100%
      </text>

      {/* Tucked ribbon fold shadows cleanly tucked under hexagon edges */}
      <polygon points="26,152 39,159 39,147" fill={`url(#${ribbonFoldId})`} opacity="0.88" />
      <polygon points="194,152 181,159 181,147" fill={`url(#${ribbonFoldId})`} opacity="0.88" />

      {/* Horizontal notched swallowtail ribbon banner (y=98..152, exact midpoint y=125) */}
      <polygon
        points="8,98 212,98 198,125 212,152 8,152 22,125"
        fill={`url(#${ribbonId})`}
      />

      {/* Copper-gold top and bottom trim lines inside ribbon (y=102..148) */}
      <line x1="17" y1="102" x2="203" y2="102" stroke="#E99E65" strokeWidth={compact ? 2.2 : 1.15} strokeOpacity="0.85" />
      <line x1="17" y1="148" x2="203" y2="148" stroke="#E99E65" strokeWidth={compact ? 2.2 : 1.15} strokeOpacity="0.85" />

      {compact ? (
        <>
          <text
            x="110"
            y="133"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif"
            fontWeight="700"
            fontSize="22"
            letterSpacing="0.8"
          >
            15 DAYS
          </text>
          {/* Single crisp center star in lower apex for compact 32px clarity */}
          <path
            d="M110 160l2.3 5 5.5.6-4.1 3.7 1.1 5.4-4.8-2.7-4.8 2.7 1.1-5.4-4.1-3.7 5.5-.6 2.3-5z"
            fill="#0A2A66"
          />
        </>
      ) : (
        <>
          <text
            x="110"
            y="118.5"
            textAnchor="middle"
            fill="#F4DDC5"
            fontFamily="'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif"
            fontWeight="600"
            fontSize="14"
            letterSpacing="1.8"
          >
            MONEY BACK
          </text>
          <line x1="48" y1="125" x2="172" y2="125" stroke="#E99E65" strokeWidth="1" strokeOpacity="0.65" />
          <text
            x="110"
            y="142"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif"
            fontWeight="700"
            fontSize="15"
            letterSpacing="1.5"
          >
            GUARANTEE
          </text>

          {/* Lower gold facet 15 DAYS comfortably inside inner hexagon slanted borders (54px text inside 74px inner width) */}
          <text
            x="110"
            y="167.5"
            textAnchor="middle"
            fill="#0A2A66"
            fontFamily="'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif"
            fontWeight="700"
            fontSize="11.5"
            letterSpacing="1.1"
          >
            15 DAYS
          </text>
          <path
            d="M110 173l1.2 2.5 2.8.3-2.1 1.9.6 2.7-2.5-1.4-2.5 1.4.6-2.7-2.1-1.9 2.8-.3 1.2-2.5z"
            fill="#0A2A66"
            opacity="0.85"
          />
        </>
      )}
    </svg>
  );
};
