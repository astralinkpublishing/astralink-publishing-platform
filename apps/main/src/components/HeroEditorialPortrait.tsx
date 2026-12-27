import React, { useId, useState } from 'react';
import { motion, useMotionTemplate, useMotionValue, useReducedMotion, type MotionStyle } from 'motion/react';

interface HeroEditorialPortraitProps {
  src?: string;
  alt?: string;
}

const buildSparklePath = (cx: number, cy: number, r: number, innerRatio = 0.22): string => {
  const w = r * innerRatio;
  return `M ${cx} ${cy - r} Q ${cx + w} ${cy - w} ${cx + r} ${cy} Q ${cx + w} ${cy + w} ${cx} ${cy + r} Q ${cx - w} ${cy + w} ${cx - r} ${cy} Q ${cx - w} ${cy - w} ${cx} ${cy - r} Z`;
};

export const HeroEditorialPortrait: React.FC<HeroEditorialPortraitProps> = ({
  src = '/assets/aistudio/astralink-editorial-portrait.webp',
  alt = 'Author proudly holding her published hardcover book, The Alchemy of Words, by Astralink Publishing',
}) => {
  const uid = useId().replace(/:/g, '');
  const shouldReduceMotion = useReducedMotion();
  const [imageError, setImageError] = useState(false);
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const pointerXOffset = useMotionTemplate`${pointerX}px`;
  const pointerYOffset = useMotionTemplate`${pointerY}px`;
  const pointerStyle: MotionStyle & Record<'--hero-pointer-x' | '--hero-pointer-y', typeof pointerXOffset> = {
    '--hero-pointer-x': pointerXOffset,
    '--hero-pointer-y': pointerYOffset,
  };

  const ids = {
    clipPortrait: `hero-portrait-clip-${uid}`,
    shadowPortrait: `hero-portrait-shadow-${uid}`,
    shadowHalo: `hero-halo-shadow-${uid}`,
    gradCopperRing: `hero-grad-copper-ring-${uid}`,
    gradHaloSoft: `hero-grad-halo-soft-${uid}`,
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (shouldReduceMotion || e.pointerType === 'touch') return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    pointerX.set(Math.max(-0.5, Math.min(0.5, nx)));
    pointerY.set(Math.max(-0.5, Math.min(0.5, ny)));
  };

  const handlePointerLeave = () => {
    pointerX.set(0);
    pointerY.set(0);
  };

  // Soft Icy Blue Main Halo geometry
  const haloCx = 280;
  const haloCy = 322;
  const haloR = 210;

  // Thin Metallic Copper Elliptical Orbit (Back arc behind portrait, Front arc cleanly below book)
  const orbitCx = 280;
  const orbitCy = 326;
  const orbitRx = 254;
  const orbitRy = 146;
  const orbitTilt = -18;

  const backOrbitPath = `M ${orbitCx - orbitRx} ${orbitCy} A ${orbitRx} ${orbitRy} 0 0 1 ${orbitCx + orbitRx} ${orbitCy}`;
  const frontOrbitPath = `M ${orbitCx + orbitRx} ${orbitCy} A ${orbitRx} ${orbitRy} 0 0 1 ${orbitCx - orbitRx} ${orbitCy}`;

  return (
    <motion.div
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={shouldReduceMotion ? undefined : pointerStyle}
      className="relative w-full max-w-[350px] sm:max-w-[430px] lg:max-w-[495px] mx-auto select-none"
    >
      <svg
        viewBox="0 0 560 572"
        role="img"
        aria-label={alt}
        className="relative z-10 w-full h-auto overflow-visible block"
      >
        <defs>
          {/* Official Signature Metallic Copper Gradient (135deg, seamless across back & front orbit) */}
          <linearGradient
            id={ids.gradCopperRing}
            gradientUnits="userSpaceOnUse"
            x1="26"
            y1="154"
            x2="534"
            y2="492"
          >
            <stop offset="0%" stopColor="#AD5528" />
            <stop offset="25%" stopColor="#CE6C2F" />
            <stop offset="50%" stopColor="#E99E65" />
            <stop offset="75%" stopColor="#CE6C2F" />
            <stop offset="100%" stopColor="#AD5528" />
          </linearGradient>

          {/* Subtle matte tonal depth on the #E2EAF5 Main Halo */}
          <radialGradient id={ids.gradHaloSoft} cx="38%" cy="30%" r="72%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.38" />
            <stop offset="58%" stopColor="#E2EAF5" stopOpacity="0" />
            <stop offset="100%" stopColor="#53647C" stopOpacity="0.06" />
          </radialGradient>

          {/* Calm Subtle Elevation Shadow Behind the #E2EAF5 Halo */}
          <filter id={ids.shadowHalo} x="-12%" y="-12%" width="124%" height="124%">
            <feDropShadow
              dx="0"
              dy="12"
              stdDeviation="14"
              floodColor="#0D1B33"
              floodOpacity="0.08"
            />
          </filter>

          {/* Restrained Studio Depth Shadow for the Unchanged Model Photograph */}
          <filter id={ids.shadowPortrait} x="-10%" y="-6%" width="120%" height="118%">
            <feDropShadow
              dx="0"
              dy="10"
              stdDeviation="8"
              floodColor="#0D1B33"
              floodOpacity="0.16"
            />
          </filter>

          {/*
            Pop-Out Circular Halo Clip Path:
            - Wide open above y = 322 so head, hair, shoulders, and book rise cleanly above the halo.
            - Follows the exact lower semicircle of the #E2EAF5 Main Halo (cx=280, cy=322, r=210, bottom y=532)
              so the lower edge of the portrait nests cleanly inside the circular halo with zero flat crop line.
          */}
          <clipPath id={ids.clipPortrait}>
            <path
              d={`M 0 0 L 560 0 L 560 ${haloCy} L ${haloCx + haloR} ${haloCy} A ${haloR} ${haloR} 0 0 1 ${haloCx - haloR} ${haloCy} L 0 ${haloCy} Z`}
            />
          </clipPath>
        </defs>

        {/* LAYER 1: SOFT ICY BLUE MAIN HALO (#E2EAF5) */}
        <g
          style={{
            transform: 'translate3d(calc(var(--hero-pointer-x, 0px) * -6), calc(var(--hero-pointer-y, 0px) * -4), 0)',
            transition: shouldReduceMotion ? 'none' : 'transform 240ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <circle
            cx={haloCx}
            cy={haloCy}
            r={haloR}
            fill="#E2EAF5"
            filter={`url(#${ids.shadowHalo})`}
          />
          <circle cx={haloCx} cy={haloCy} r={haloR} fill={`url(#${ids.gradHaloSoft})`} />
          <circle
            cx={haloCx}
            cy={haloCy}
            r={haloR}
            fill="none"
            stroke="#53647C"
            strokeOpacity="0.22"
            strokeWidth="1.8"
          />
        </g>

        {/* LAYER 2: THIN METALLIC COPPER ELLIPTICAL ORBIT — BACK ARC (BEHIND MODEL) */}
        <g
          style={{
            transform: 'translate3d(calc(var(--hero-pointer-x, 0px) * -3), calc(var(--hero-pointer-y, 0px) * -2), 0)',
            transition: shouldReduceMotion ? 'none' : 'transform 240ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <g transform={`rotate(${orbitTilt} ${orbitCx} ${orbitCy})`}>
            <path
              d={backOrbitPath}
              fill="none"
              stroke={`url(#${ids.gradCopperRing})`}
              strokeWidth="2.2"
              strokeLinecap="round"
              opacity="0.88"
            />
          </g>
        </g>

        {/* LAYER 3: MODEL PHOTOGRAPH (COMPLETELY UNCHANGED) */}
        <g
          clipPath={`url(#${ids.clipPortrait})`}
          style={{
            transform: 'translate3d(calc(var(--hero-pointer-x, 0px) * 3), calc(var(--hero-pointer-y, 0px) * 1.5), 0)',
            transition: shouldReduceMotion ? 'none' : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          {!imageError ? (
            <image
              href={src}
              x="66"
              y="12"
              width="428"
              height="535"
              preserveAspectRatio="xMidYMid meet"
              filter={`url(#${ids.shadowPortrait})`}
              onError={() => setImageError(true)}
            />
          ) : (
            <g>
              <circle cx={haloCx} cy={haloCy} r="110" fill="#0A2A66" opacity="0.14" />
              <text
                x={haloCx}
                y={haloCy + 6}
                textAnchor="middle"
                fill="#0A2A66"
                fontFamily="Playfair Display, Georgia, serif"
                fontSize="22"
                fontWeight="700"
              >
                Astralink Publishing
              </text>
            </g>
          )}
        </g>

        {/* LAYER 4: THIN METALLIC COPPER ELLIPTICAL ORBIT — FRONT ARC (BELOW BOOK) */}
        <g
          className="pointer-events-none"
          style={{
            transform: 'translate3d(calc(var(--hero-pointer-x, 0px) * 1.5), calc(var(--hero-pointer-y, 0px) * 1), 0)',
            transition: shouldReduceMotion ? 'none' : 'transform 240ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <g transform={`rotate(${orbitTilt} ${orbitCx} ${orbitCy})`}>
            <path
              d={frontOrbitPath}
              fill="none"
              stroke={`url(#${ids.gradCopperRing})`}
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          </g>
        </g>

        {/* LAYER 5: THREE CALM SIGNATURE SPARKLES (1 ASTRALINK NAVY #0A2A66 + 2 SIGNATURE COPPER #CE6C2F) */}
        <g aria-hidden="true" className="pointer-events-none">
          {/* Sparkle 1 (Primary): Astralink Navy #0A2A66 — Upper-Right */}
          <path d={buildSparklePath(466, 132, 16, 0.21)} fill="#0A2A66" />
          {/* Sparkle 2 (Small): Signature Copper #CE6C2F — Upper-Left */}
          <path d={buildSparklePath(92, 162, 10, 0.22)} fill="#CE6C2F" />
          {/* Sparkle 3 (Small): Signature Copper #CE6C2F — Lower-Right Along Orbit */}
          <path d={buildSparklePath(486, 442, 9.5, 0.22)} fill="#CE6C2F" />
        </g>
      </svg>
    </motion.div>
  );
};
