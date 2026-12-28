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

/**
 * Google Gemini-inspired bottom liquid aurora ribbon wave.
 * Flows smoothly along the bottom edge and modulates organically with live mic
 * and AI speech frequency energy, colored separately for Jarvis vs Hania.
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
    let smoothEnergy = 0.16;
    let phase = 0;
    let rafId = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.round(rect.width * dpr));
      const h = Math.max(120, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const drawFrame = (animateTime: number) => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const isHania = assistantRef.current === 'hania';
      const curState = stateRef.current;
      const curMuted = mutedRef.current;

      // Measure real audio energy from input or output analyser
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
          let total = 0;
          for (let i = 0; i < freqData.length; i++) total += freqData[i];
          rawAudio = total / freqData.length / 255;
        } catch {
          rawAudio = 0;
        }
      }

      if (curState === 'speaking') {
        rawAudio = Math.max(rawAudio, 0.34 + 0.25 * Math.sin(animateTime * 0.008));
      } else if (curState === 'thinking') {
        rawAudio = Math.max(rawAudio, 0.24 + 0.12 * Math.sin(animateTime * 0.006));
      } else if (curState === 'listening' && !curMuted) {
        rawAudio = Math.max(rawAudio, micRef.current * 0.9, 0.12);
      } else {
        rawAudio = 0.07;
      }

      smoothEnergy = smoothAudioEnergy(smoothEnergy, rawAudio, 0.24, 0.09);

      // Soft base aurora floor wash
      const darkMode = isDarkRef.current;
      const baseGlow = ctx.createLinearGradient(0, h, 0, h * 0.15);
      if (isHania) {
        baseGlow.addColorStop(0, darkMode ? 'rgba(224, 91, 136, 0.36)' : 'rgba(224, 91, 136, 0.24)');
        baseGlow.addColorStop(0.55, darkMode ? 'rgba(244, 114, 182, 0.14)' : 'rgba(244, 114, 182, 0.09)');
        baseGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else {
        baseGlow.addColorStop(0, darkMode ? 'rgba(255, 138, 61, 0.38)' : 'rgba(242, 122, 61, 0.24)');
        baseGlow.addColorStop(0.55, darkMode ? 'rgba(255, 193, 69, 0.15)' : 'rgba(255, 176, 32, 0.09)');
        baseGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = baseGlow;
      ctx.fillRect(0, 0, w, h);

      // Three flowing Gemini-like liquid wave ribbons
      const ribbons = isHania
        ? [
            {
              stops: ['rgba(255, 143, 177, 0.08)', 'rgba(255, 143, 177, 0.52)', 'rgba(219, 39, 119, 0.48)', 'rgba(255, 194, 212, 0.10)'],
              ampBase: 0.13,
              speed: 1.0,
              freq: 2.3,
              offsetY: 0.68,
            },
            {
              stops: ['rgba(244, 63, 94, 0.06)', 'rgba(251, 207, 232, 0.55)', 'rgba(244, 114, 182, 0.44)', 'rgba(232, 111, 136, 0.08)'],
              ampBase: 0.17,
              speed: -1.35,
              freq: 3.1,
              offsetY: 0.74,
            },
            {
              stops: ['rgba(184, 66, 103, 0.12)', 'rgba(255, 228, 230, 0.55)', 'rgba(244, 114, 182, 0.62)', 'rgba(184, 66, 103, 0.12)'],
              ampBase: 0.11,
              speed: 1.85,
              freq: 4.0,
              offsetY: 0.80,
            },
          ]
        : [
            {
              stops: ['rgba(255, 193, 69, 0.08)', 'rgba(255, 176, 32, 0.52)', 'rgba(240, 123, 24, 0.48)', 'rgba(255, 220, 130, 0.10)'],
              ampBase: 0.13,
              speed: 1.0,
              freq: 2.3,
              offsetY: 0.68,
            },
            {
              stops: ['rgba(242, 122, 61, 0.06)', 'rgba(255, 232, 185, 0.55)', 'rgba(255, 145, 50, 0.45)', 'rgba(255, 193, 69, 0.08)'],
              ampBase: 0.17,
              speed: -1.35,
              freq: 3.1,
              offsetY: 0.74,
            },
            {
              stops: ['rgba(194, 81, 31, 0.12)', 'rgba(255, 245, 220, 0.55)', 'rgba(255, 170, 55, 0.62)', 'rgba(194, 81, 31, 0.12)'],
              ampBase: 0.11,
              speed: 1.85,
              freq: 4.0,
              offsetY: 0.80,
            },
          ];

      ribbons.forEach((rib, idx) => {
        const grad = ctx.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, rib.stops[0]);
        grad.addColorStop(0.32, rib.stops[1]);
        grad.addColorStop(0.68, rib.stops[2]);
        grad.addColorStop(1, rib.stops[3]);

        ctx.beginPath();
        ctx.moveTo(0, h);
        const steps = 48;
        const ampPx = h * (rib.ampBase + smoothEnergy * 0.28);

        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const x = t * w;
          // Edge taper so sides blend smoothly into zero
          const edgeEnvelope = Math.sin(t * Math.PI);
          const wave =
            Math.sin(t * Math.PI * rib.freq + phase * rib.speed + idx * 1.4) * 0.65 +
            Math.cos(t * Math.PI * (rib.freq * 1.65) - phase * rib.speed * 0.75) * 0.35;
          const y = h * rib.offsetY - wave * ampPx * edgeEnvelope;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        ctx.fillStyle = grad;
        ctx.fill();

        // Crisp luminous top edge highlight along the wave crest
        ctx.save();
        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const x = t * w;
          const edgeEnvelope = Math.sin(t * Math.PI);
          const wave =
            Math.sin(t * Math.PI * rib.freq + phase * rib.speed + idx * 1.4) * 0.65 +
            Math.cos(t * Math.PI * (rib.freq * 1.65) - phase * rib.speed * 0.75) * 0.35;
          const y = h * rib.offsetY - wave * ampPx * edgeEnvelope;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineWidth = Math.max(1.5, h * 0.012);
        ctx.strokeStyle = isHania
          ? `rgba(255, 224, 236, ${0.26 + smoothEnergy * 0.42})`
          : `rgba(255, 240, 200, ${0.26 + smoothEnergy * 0.42})`;
        ctx.stroke();
        ctx.restore();
      });

      if (!prefersReduced) {
        phase += 0.032 + smoothEnergy * 0.048;
      }
    };

    if (prefersReduced) {
      drawFrame(0);
    } else {
      const loop = (ts: number) => {
        drawFrame(ts);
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
      className="jv-aurora-in pointer-events-none absolute inset-x-0 bottom-0 z-[18] h-[160px] overflow-hidden sm:h-[195px]"
    >
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
};
