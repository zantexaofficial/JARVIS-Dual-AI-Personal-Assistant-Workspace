import React, { useEffect, useRef } from 'react';
import type { AssistantId } from '../types.ts';
import type { HologramState } from '../utils/hologram.ts';
import { smoothAudioEnergy } from '../utils/liveVoice.ts';

interface GeminiAuroraWaveProps {
  assistant: AssistantId;
  active: boolean;
  state: HologramState;
  micLevel: number;
  muted?: boolean;
  reduceMotion?: boolean;
  inputAnalyserRef?: React.MutableRefObject<AnalyserNode | null>;
  outputAnalyserRef?: React.MutableRefObject<AnalyserNode | null>;
  isDark?: boolean;
}

interface BlurRibbon {
  baseOffset: number;
  ampScale: number;
  freq: number;
  speed: number;
  phase: number;
  alpha: number;
  blurPx: number;
  stops: Array<[number, string]>;
}

/**
 * Gemini-style misty blur aurora wave anchored along the bottom of the active chat sheet.
 * Uses multi-layer Gaussian blurred gradient ribbons modulated in real time by live voice
 * Web Audio FFT frequencies and speaking cadence.
 */
export const GeminiAuroraWave: React.FC<GeminiAuroraWaveProps> = ({
  assistant,
  active,
  state,
  micLevel,
  muted = false,
  reduceMotion = false,
  inputAnalyserRef,
  outputAnalyserRef,
  isDark = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const micRef = useRef(micLevel);
  const mutedRef = useRef(muted);
  const assistantRef = useRef(assistant);
  const isDarkRef = useRef(isDark);

  stateRef.current = state;
  micRef.current = micLevel;
  mutedRef.current = muted;
  assistantRef.current = assistant;
  isDarkRef.current = isDark;

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      reduceMotion ||
      (typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    const freqData = new Uint8Array(64);
    let smoothEnergy = 0.22;
    let time = 0;
    let rafId = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(320, rect.width);
      height = Math.max(180, rect.height);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawAuroraRibbon = (
      baseY: number,
      amplitude: number,
      freq: number,
      speed: number,
      phaseOffset: number,
      colorStops: Array<[number, string]>,
      alpha: number,
      blurPx: number,
      energy: number,
      energyLiftPx: number,
    ) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      if (typeof ctx.filter === 'string') {
        ctx.filter = `blur(${blurPx}px)`;
      } else {
        const fallbackCtx = ctx as CanvasRenderingContext2D;
        fallbackCtx.shadowColor = colorStops[1]?.[1] ?? 'rgba(255, 180, 90, 0.7)';
        fallbackCtx.shadowBlur = blurPx;
      }

      const grad = ctx.createLinearGradient(0, baseY - amplitude * 1.4, width, height);
      colorStops.forEach(([stop, col]) => grad.addColorStop(stop, col));
      ctx.fillStyle = grad;

      ctx.beginPath();
      ctx.moveTo(0, height);
      const step = 10;
      for (let x = 0; x <= width + step; x += step) {
        const nx = Math.min(1, x / width);
        const envelope = Math.sin(nx * Math.PI);
        const wave1 = Math.sin(nx * freq * Math.PI * 2 + time * speed + phaseOffset);
        const wave2 =
          Math.cos(nx * (freq * 1.7) * Math.PI * 2 - time * (speed * 0.7) + phaseOffset * 1.3) * 0.45;
        const y =
          baseY -
          (wave1 + wave2) * amplitude * (0.35 + envelope * 0.95) -
          envelope * energy * energyLiftPx;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const drawFrame = () => {
      if (!width || !height) return;
      ctx.clearRect(0, 0, width, height);

      const isHania = assistantRef.current === 'hania';
      const darkMode = isDarkRef.current;
      const curState = stateRef.current;
      const curMuted = mutedRef.current;

      // Measure live Web Audio FFT voice energy
      let rawAudio = 0;
      const analyser =
        curState === 'speaking'
          ? outputAnalyserRef?.current
          : !curMuted
            ? inputAnalyserRef?.current
            : null;
      if (analyser) {
        try {
          analyser.getByteFrequencyData(freqData);
          let sum = 0;
          for (let i = 0; i < freqData.length; i++) sum += freqData[i];
          const avg = sum / (freqData.length * 255);
          rawAudio = Math.min(1, avg * 2.75);
        } catch {
          rawAudio = 0;
        }
      }

      let targetEnergy = 0.08;
      if (curMuted && curState !== 'speaking') {
        targetEnergy = 0.06;
      } else if (curState === 'speaking') {
        const cadence = Math.max(0, Math.sin(time * 1.9) * Math.sin(time * 0.65));
        targetEnergy = Math.max(rawAudio, 0.24 + cadence * 0.62 + Math.sin(time * 3.1) * 0.06);
      } else if (curState === 'thinking') {
        targetEnergy = 0.2 + 0.12 * Math.sin(time * 2.4);
      } else if (curState === 'listening') {
        const micBoost = Math.min(1, Math.max(micRef.current * 1.25, rawAudio));
        targetEnergy = Math.max(0.14, micBoost);
      }

      smoothEnergy = smoothAudioEnergy(smoothEnergy, targetEnergy, 0.18, 0.09);

      if (!prefersReduced) {
        time += curMuted && curState !== 'speaking' ? 0.008 : 0.022 + smoothEnergy * 0.014;
      }

      // Soft bottom atmospheric bloom (clamped well inside height so no hard cutoff appears)
      ctx.save();
      const bgGlow = ctx.createRadialGradient(
        width * 0.5,
        height * 1.04,
        12,
        width * 0.5,
        height * 1.04,
        Math.min(width * 0.56, height * 0.92),
      );
      if (isHania) {
        bgGlow.addColorStop(0, darkMode ? 'rgba(236, 72, 153, 0.34)' : 'rgba(236, 72, 153, 0.22)');
        bgGlow.addColorStop(0.52, darkMode ? 'rgba(139, 92, 246, 0.16)' : 'rgba(244, 114, 182, 0.11)');
        bgGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else {
        bgGlow.addColorStop(0, darkMode ? 'rgba(245, 158, 11, 0.34)' : 'rgba(242, 132, 54, 0.22)');
        bgGlow.addColorStop(0.52, darkMode ? 'rgba(217, 119, 6, 0.16)' : 'rgba(251, 191, 36, 0.11)');
        bgGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();

      const base = height * 0.72;
      const amp = 14 + smoothEnergy * 34;
      const energyLiftPx = 38;

      const ribbons: BlurRibbon[] = isHania
        ? [
            {
              baseOffset: -14,
              ampScale: 1.15,
              freq: 1.35,
              speed: 1.1,
              phase: 0.2,
              alpha: darkMode ? 0.62 : 0.44,
              blurPx: 38,
              stops: [
                [0.0, 'rgba(124, 58, 237, 0.78)'],
                [0.45, 'rgba(192, 38, 211, 0.85)'],
                [0.8, 'rgba(236, 72, 153, 0.78)'],
                [1.0, 'rgba(244, 114, 182, 0.68)'],
              ],
            },
            {
              baseOffset: 6,
              ampScale: 0.9,
              freq: 1.8,
              speed: 1.55,
              phase: 2.1,
              alpha: darkMode ? 0.72 : 0.52,
              blurPx: 24,
              stops: [
                [0.0, 'rgba(168, 85, 247, 0.88)'],
                [0.35, 'rgba(236, 72, 153, 0.94)'],
                [0.7, 'rgba(251, 113, 133, 0.9)'],
                [1.0, 'rgba(244, 114, 182, 0.76)'],
              ],
            },
            {
              baseOffset: 24,
              ampScale: 0.62,
              freq: 2.2,
              speed: 1.9,
              phase: 4.0,
              alpha: darkMode ? 0.56 : 0.46,
              blurPx: 13,
              stops: [
                [0.0, 'rgba(232, 121, 249, 0.82)'],
                [0.5, 'rgba(249, 168, 212, 0.95)'],
                [1.0, 'rgba(251, 207, 232, 0.85)'],
              ],
            },
          ]
        : [
            {
              baseOffset: -14,
              ampScale: 1.15,
              freq: 1.35,
              speed: 1.1,
              phase: 0.2,
              alpha: darkMode ? 0.62 : 0.44,
              blurPx: 38,
              stops: [
                [0.0, 'rgba(194, 65, 12, 0.78)'],
                [0.45, 'rgba(217, 119, 6, 0.86)'],
                [0.8, 'rgba(245, 158, 11, 0.8)'],
                [1.0, 'rgba(251, 113, 133, 0.68)'],
              ],
            },
            {
              baseOffset: 6,
              ampScale: 0.9,
              freq: 1.8,
              speed: 1.55,
              phase: 2.1,
              alpha: darkMode ? 0.72 : 0.52,
              blurPx: 24,
              stops: [
                [0.0, 'rgba(251, 146, 60, 0.88)'],
                [0.35, 'rgba(245, 158, 11, 0.94)'],
                [0.68, 'rgba(251, 191, 36, 0.9)'],
                [1.0, 'rgba(244, 114, 182, 0.74)'],
              ],
            },
            {
              baseOffset: 24,
              ampScale: 0.62,
              freq: 2.2,
              speed: 1.9,
              phase: 4.0,
              alpha: darkMode ? 0.56 : 0.46,
              blurPx: 13,
              stops: [
                [0.0, 'rgba(253, 186, 116, 0.82)'],
                [0.5, 'rgba(253, 230, 138, 0.95)'],
                [1.0, 'rgba(254, 205, 211, 0.85)'],
              ],
            },
          ];

      for (const rib of ribbons) {
        drawAuroraRibbon(
          base + rib.baseOffset,
          amp * rib.ampScale,
          rib.freq,
          rib.speed,
          rib.phase,
          rib.stops,
          rib.alpha,
          rib.blurPx,
          smoothEnergy,
          energyLiftPx,
        );
      }
    };

    if (prefersReduced) {
      drawFrame();
    } else {
      const loop = () => {
        drawFrame();
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    }

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [active, reduceMotion, inputAnalyserRef, outputAnalyserRef]);

  if (!active) return null;

  return (
    <div
      data-testid="gemini-aurora-wave"
      aria-hidden="true"
      className="jv-aurora-in pointer-events-none absolute inset-x-0 bottom-0 z-[18] h-[200px] overflow-hidden sm:h-[240px]"
      style={{
        maskImage: 'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.42) 34%, black 70%)',
        WebkitMaskImage:
          'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.42) 34%, black 70%)',
      }}
    >
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
};
