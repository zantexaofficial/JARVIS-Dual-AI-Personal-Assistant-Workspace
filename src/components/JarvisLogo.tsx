import React from 'react';
import type { AssistantId } from '../types.ts';

interface JarvisLogoMarkProps {
  size?: number;
  variant?: 'mark' | 'icon';
  assistant?: AssistantId;
  className?: string;
}

export const JarvisLogoMark: React.FC<JarvisLogoMarkProps> = ({
  size = 32,
  variant = 'mark',
  assistant = 'jarvis',
  className = '',
}) => {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, '');
  const isHania = assistant === 'hania';

  const glowColor = isHania ? '#E86F88' : '#F27A3D';
  const ringStop0 = isHania ? '#FFE0CC' : '#FFD79A';
  const ringStop1 = isHania ? '#E86F88' : '#F27A3D';
  const ringStop2 = isHania ? '#F2A5A0' : '#F2A5A0';
  const coreStop0 = isHania ? '#FFA7B9' : '#FFA766';
  const coreStop1 = isHania ? '#B84267' : '#D9531A';
  const bg0 = isHania ? '#3D222D' : '#3D2B1F';
  const bg1 = isHania ? '#1E1117' : '#1F1610';

  const orb = (
    <g>
      <circle cx="128" cy="128" r="92" fill="none" stroke={`url(#ring_${uid})`} strokeWidth="12" />
      <circle cx="128" cy="128" r="72" fill={`url(#core_${uid})`} />
      <circle cx="128" cy="128" r="72" fill={`url(#shine_${uid})`} />
      <rect x="87" y="110" width="10" height="36" rx="5" fill="#FFFFFF" />
      <rect x="105" y="96" width="10" height="64" rx="5" fill="#FFFFFF" />
      <rect x="123" y="84" width="10" height="88" rx="5" fill="#FFFFFF" />
      <rect x="141" y="100" width="10" height="56" rx="5" fill="#FFFFFF" />
      <rect x="159" y="113" width="10" height="30" rx="5" fill="#FFFFFF" />
    </g>
  );

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      role="img"
      aria-label={isHania ? 'HANIA logo' : 'Jarvis logo'}
      className={className}
    >
      <defs>
        <radialGradient id={`glow_${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0.58" stopColor={glowColor} stopOpacity="0.52" />
          <stop offset="1" stopColor={glowColor} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`ring_${uid}`} x1="30" y1="30" x2="226" y2="226" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={ringStop0} />
          <stop offset="0.5" stopColor={ringStop1} />
          <stop offset="1" stopColor={ringStop2} />
        </linearGradient>
        <linearGradient id={`core_${uid}`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor={coreStop0} />
          <stop offset="1" stopColor={coreStop1} />
        </linearGradient>
        <radialGradient id={`shine_${uid}`} cx="30%" cy="24%" r="55%">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.75" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`bg_${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={bg0} />
          <stop offset="1" stopColor={bg1} />
        </linearGradient>
      </defs>

      {variant === 'icon' ? (
        <g>
          <rect width="256" height="256" rx="58" fill={`url(#bg_${uid})`} />
          <g transform="translate(128 128) scale(0.8) translate(-128 -128)">
            <circle cx="128" cy="128" r="124" fill={`url(#glow_${uid})`} />
            {orb}
          </g>
        </g>
      ) : (
        <g>
          <circle cx="128" cy="128" r="124" fill={`url(#glow_${uid})`} />
          {orb}
        </g>
      )}
    </svg>
  );
};

export const MiniOrbDot: React.FC<{ assistant?: AssistantId; size?: number }> = ({
  assistant = 'jarvis',
  size = 22,
}) => {
  const isHania = assistant === 'hania';
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full"
      style={{
        width: size,
        height: size,
        background: isHania
          ? 'conic-gradient(from 20deg, #FFD7B8, #E86F88, #F2A5A0, #FFE0CC, #FFD7B8)'
          : 'conic-gradient(from 20deg, #FFC48F, #F27A3D, #F2A5A0, #FFD79A, #FFC48F)',
        boxShadow: isHania
          ? '0 0 10px rgba(232, 111, 136, 0.45)'
          : '0 0 10px rgba(242, 122, 61, 0.45)',
      }}
    />
  );
};
