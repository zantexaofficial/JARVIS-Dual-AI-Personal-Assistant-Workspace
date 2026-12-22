import React from 'react';
import type { AssistantId } from '../types.ts';
import { ASSISTANT_PROFILES } from '../utils/assistant.ts';

interface AuraOrbProps {
  assistant: AssistantId;
  state?: 'idle' | 'listening' | 'thinking' | 'speaking';
  size?: 'sm' | 'md' | 'lg';
  audioLevel?: number; // 0..1 optional real mic reactivity
}

export const AuraOrb: React.FC<AuraOrbProps> = ({
  assistant,
  state = 'idle',
  size = 'lg',
  audioLevel = 0,
}) => {
  const profile = ASSISTANT_PROFILES[assistant];
  const dim = size === 'lg' ? 176 : size === 'md' ? 68 : 28;
  const innerRing = Math.round(dim * 0.72);
  const core = Math.round(dim * 0.65);
  const isActive = state === 'thinking' || state === 'speaking' || state === 'listening';
  const boost = 1 + Math.min(0.28, audioLevel * 0.32);

  return (
    <div
      className="relative flex shrink-0 items-center justify-center select-none"
      style={{ width: dim, height: dim }}
      aria-hidden="true"
    >
      {/* Ambient glow */}
      <div
        className="aura-glow absolute rounded-full blur-xl transition-transform duration-150"
        style={{
          inset: -Math.round(dim * 0.24),
          transform: `scale(${boost})`,
          background:
            assistant === 'hania'
              ? 'radial-gradient(circle, rgba(232,111,136,.40), rgba(242,165,160,.20) 45%, transparent 70%)'
              : 'radial-gradient(circle, rgba(242,122,61,.42), rgba(242,165,160,.20) 45%, transparent 70%)',
        }}
      />

      {/* Ripple rings */}
      {size === 'lg' && (
        <>
          <div
            className="aura-ring absolute rounded-full"
            style={{
              width: innerRing,
              height: innerRing,
              border: `1.5px solid ${assistant === 'hania' ? 'rgba(184,66,103,.42)' : 'rgba(194,81,31,.45)'}`,
              animationDuration: state === 'thinking' ? '2.2s' : '4.5s',
            }}
          />
          <div
            className="aura-ring2 absolute rounded-full"
            style={{
              width: innerRing,
              height: innerRing,
              border: `1.5px solid ${assistant === 'hania' ? 'rgba(184,66,103,.32)' : 'rgba(194,81,31,.35)'}`,
              animationDuration: state === 'thinking' ? '2.2s' : '4.5s',
            }}
          />
        </>
      )}

      {/* Conic spinning halo */}
      <div
        className={`${state === 'thinking' ? 'aura-spin-fast' : 'aura-spin'} absolute rounded-full`}
        style={{
          width: Math.round(dim * 0.73),
          height: Math.round(dim * 0.73),
          background: profile.orbRing,
          filter: size === 'sm' ? 'blur(1px)' : 'blur(5px)',
          transform: `scale(${boost})`,
        }}
      />

      {/* Glossy orb core */}
      <div
        className="absolute rounded-full transition-transform duration-150"
        style={{
          width: core,
          height: core,
          transform: `scale(${boost})`,
          background: profile.orbCore,
          boxShadow:
            assistant === 'hania'
              ? 'inset 0 0 18px rgba(255,255,255,.5), 0 8px 24px rgba(158,51,85,.35)'
              : 'inset 0 0 18px rgba(255,255,255,.5), 0 8px 24px rgba(194,81,31,.35)',
        }}
      />

      {/* 5 waveform bars */}
      {size !== 'sm' && (
        <div
          className="relative flex items-center"
          style={{ gap: size === 'lg' ? 4 : 2.5, height: size === 'lg' ? 34 : 18 }}
        >
          {[0.42, 0.76, 1, 0.65, 0.36].map((h, idx) => (
            <span
              key={idx}
              className="aura-bar rounded-full bg-white"
              style={{
                width: size === 'lg' ? 4 : 2.5,
                height: `${Math.round(h * (size === 'lg' ? 34 : 18))}px`,
                animationDelay: `${-0.1 - idx * 0.2}s`,
                animationDuration: isActive
                  ? state === 'speaking'
                    ? '0.55s'
                    : state === 'thinking'
                      ? '0.75s'
                      : '0.95s'
                  : '1.25s',
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};
