import React from 'react';
import type { AssistantId } from '../types.ts';

interface JarvisLogoMarkProps {
  size?: number;
  variant?: 'mark' | 'icon';
  assistant?: AssistantId;
  className?: string;
  decorative?: boolean;
}

/**
 * Official JARVIS & HANIA dual Frosted Glass Venn Orbs logo mark (transparent PNG).
 * Left orb (warm amber) represents JARVIS; right orb (luminous rose) represents HANIA.
 * Both orbs always stay together across web, sidebar, PWA launcher, Android, and iOS.
 */
export const JarvisLogoMark: React.FC<JarvisLogoMarkProps> = ({
  size = 32,
  variant = 'mark',
  assistant = 'jarvis',
  className = '',
  decorative = false,
}) => {
  const isHania = assistant === 'hania';
  const src = size >= 96 ? '/brand-icon.png' : '/brand-mark-orbs.png';
  const label = isHania
    ? 'HANIA (rose orb) & JARVIS (amber orb) logo'
    : 'JARVIS (amber orb) & HANIA (rose orb) logo';

  return (
    <img
      src={src}
      alt={decorative ? '' : label}
      title={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
      width={size}
      height={size}
      draggable={false}
      referrerPolicy="no-referrer"
      className={`inline-block shrink-0 select-none bg-transparent object-contain ${className}`}
      style={{
        width: size,
        height: size,
        filter:
          variant === 'icon'
            ? isHania
              ? 'drop-shadow(0 8px 18px rgba(224, 91, 136, 0.28))'
              : 'drop-shadow(0 8px 18px rgba(242, 122, 61, 0.28))'
            : undefined,
      }}
    />
  );
};

export type ChatOrbMode = 'breathe' | 'orbit' | 'pulse' | 'static';

interface ChatOrbAvatarProps {
  assistant?: AssistantId;
  mode?: ChatOrbMode;
  size?: number;
  className?: string;
}

/**
 * Animated transparent frosted-glass dual-orb avatar for chat messages.
 * Both orbs stay visible (left amber = Jarvis, right rose = Hania) with the
 * speaking assistant brought subtly forward.
 */
export const ChatOrbAvatar: React.FC<ChatOrbAvatarProps> = ({
  assistant = 'jarvis',
  mode = 'breathe',
  size = 28,
  className = '',
}) => {
  const isHania = assistant === 'hania';
  const height = Math.round(size * 0.66);
  const label = isHania
    ? 'Hania (rose orb) · Jarvis (amber orb)'
    : 'Jarvis (amber orb) · Hania (rose orb)';

  return (
    <span
      className={`jv-chat-orb jv-chat-orb--${isHania ? 'hania' : 'jarvis'} ${
        mode !== 'static' ? `jv-chat-orb--${mode}` : ''
      } ${className}`}
      style={{ width: size, height }}
      title={label}
      aria-hidden="true"
    >
      <span className="jv-chat-orb-circle jv-chat-orb-jarvis" />
      <span className="jv-chat-orb-circle jv-chat-orb-hania" />
      <span className="jv-chat-orb-sync" />
    </span>
  );
};

export const MiniOrbDot: React.FC<{ assistant?: AssistantId; size?: number }> = ({
  assistant = 'jarvis',
  size = 24,
}) => {
  const isHania = assistant === 'hania';
  return (
    <img
      src="/brand-mark-orbs.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      referrerPolicy="no-referrer"
      className="inline-block shrink-0 select-none bg-transparent object-contain"
      style={{
        width: size,
        height: size,
        filter: isHania
          ? 'drop-shadow(0 0 6px rgba(232, 111, 136, 0.45))'
          : 'drop-shadow(0 0 6px rgba(242, 122, 61, 0.45))',
      }}
    />
  );
};
