import React, { useEffect, useRef, useState } from 'react';
import type { AssistantId } from '../types.ts';
import {
  buildAmbientWaveformBars,
  computeScrollingWaveformSample,
  computeWaveformLevels,
  formatRecordingDuration,
  smoothWaveformBars,
} from '../utils/audioWaveform.ts';

/**
 * Drift-free elapsed recording timer that only triggers a React re-render when the
 * integer second changes (~1Hz). Resets cleanly to 0 whenever `active` becomes false.
 */
export function useRecordingTimer(active: boolean): { elapsedSec: number; formatted: string } {
  const [elapsedSec, setElapsedSec] = useState(0);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) {
      startedAtRef.current = null;
      setElapsedSec(0);
      return;
    }

    const start = Date.now();
    startedAtRef.current = start;
    setElapsedSec(0);

    const timer = window.setInterval(() => {
      if (startedAtRef.current === null) return;
      const next = Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000));
      setElapsedSec((prev) => (prev === next ? prev : next));
    }, 250);

    return () => {
      window.clearInterval(timer);
    };
  }, [active]);

  return { elapsedSec, formatted: formatRecordingDuration(elapsedSec) };
}

interface VoiceWaveformBarProps {
  active: boolean;
  assistant: AssistantId;
  analyserRef?: React.MutableRefObject<AnalyserNode | null>;
  fallbackLevelRef?: React.MutableRefObject<number>;
  muted?: boolean;
  isDark?: boolean;
  reduceMotion?: boolean;
  variant?: 'composer' | 'pill' | 'stage';
  barCount?: number;
  className?: string;
  testId?: string;
}

/**
 * Crisp DPR-scaled HTML5 canvas waveform for voice dictation and live voice modes.
 * Renders directly inside requestAnimationFrame with zero 60Hz React state updates.
 */
export const VoiceWaveformBar: React.FC<VoiceWaveformBarProps> = ({
  active,
  assistant,
  analyserRef,
  fallbackLevelRef,
  muted = false,
  isDark = false,
  reduceMotion = false,
  variant = 'composer',
  barCount,
  className = '',
  testId,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mutedRef = useRef(muted);
  const isDarkRef = useRef(isDark);
  const assistantRef = useRef(assistant);

  mutedRef.current = muted;
  isDarkRef.current = isDark;
  assistantRef.current = assistant;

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

    const isScrolling = variant === 'composer';
    const resolvedBars =
      barCount ?? (variant === 'composer' ? 48 : variant === 'pill' ? 9 : 19);

    let smoothed = new Array<number>(resolvedBars).fill(0.12);
    // Scrolling history holds normalized [0..1] samples from oldest (left) to newest (right)
    const history = new Array<number>(resolvedBars).fill(0.08);
    let lastSamplePush = 0;
    let timeData: Uint8Array<ArrayBuffer> | null = null;
    let freqData: Uint8Array<ArrayBuffer> | null = null;
    let width = 0;
    let height = 0;
    let rafId = 0;
    let startTs = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(24, rect.width || (variant === 'pill' ? 48 : variant === 'stage' ? 140 : 200));
      height = Math.max(16, rect.height || (variant === 'pill' ? 18 : variant === 'stage' ? 24 : 28));
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(resize);
      ro.observe(canvas);
    } else {
      window.addEventListener('resize', resize);
    }

    const drawRoundBar = (x: number, y: number, w: number, h: number, r: number) => {
      const radius = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.lineTo(x + w - radius, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
      ctx.lineTo(x + w, y + h - radius);
      ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
      ctx.lineTo(x + radius, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
      ctx.lineTo(x, y + radius);
      ctx.quadraticCurveTo(x, y, x + radius, y);
      ctx.closePath();
      ctx.fill();
    };

    const draw = (now: number) => {
      const elapsedSec = (now - startTs) / 1000;
      const isMuted = mutedRef.current;
      const isHania = assistantRef.current === 'hania';
      const dark = isDarkRef.current;
      const analyser = analyserRef?.current ?? null;
      const fallbackEnergy = Math.max(0, Math.min(1, fallbackLevelRef?.current ?? 0));

      ctx.clearRect(0, 0, width, height);

      const palette = isMuted
        ? {
            start: dark ? 'rgba(255,255,255,0.22)' : 'rgba(60,46,36,0.22)',
            end: dark ? 'rgba(255,255,255,0.16)' : 'rgba(60,46,36,0.16)',
            track: dark ? 'rgba(255,255,255,0.08)' : 'rgba(60,46,36,0.08)',
          }
        : isHania
          ? {
              start: dark ? '#FF94B8' : '#E04D82',
              end: dark ? '#FB7185' : '#BE185D',
              track: dark ? 'rgba(255,148,184,0.16)' : 'rgba(224,77,130,0.12)',
            }
          : {
              start: dark ? '#FFC46B' : '#EA6A1A',
              end: dark ? '#F97316' : '#C2410C',
              track: dark ? 'rgba(255,196,107,0.16)' : 'rgba(234,106,26,0.12)',
            };

      let hasLiveSignal = false;
      let rawBars: number[] | null = null;

      if (!isMuted && analyser) {
        const binCount = analyser.frequencyBinCount;
        if (!freqData || freqData.length !== binCount) {
          freqData = new Uint8Array(new ArrayBuffer(binCount));
        }
        if (!timeData || timeData.length !== analyser.fftSize) {
          timeData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        }

        if (isScrolling) {
          analyser.getByteTimeDomainData(timeData);
          const td = computeWaveformLevels(timeData, 16, 'time');
          const sample = computeScrollingWaveformSample(td, 1.15);
          // Even in quiet rooms, keep checking whether analyser has non-silence samples
          if (sample > 0.015) hasLiveSignal = true;
          if (prefersReduced) {
            smoothed = buildAmbientWaveformBars(resolvedBars, 0.8, 0.22);
          } else if (now - lastSamplePush >= 56) {
            lastSamplePush = now;
            const liveAmp = hasLiveSignal
              ? Math.max(0.14, Math.min(1, sample))
              : 0.16 + 0.12 * Math.abs(Math.sin(elapsedSec * 2.9));
            history.shift();
            history.push(liveAmp);
          }
        } else {
          analyser.getByteFrequencyData(freqData);
          const fd = computeWaveformLevels(freqData, resolvedBars, 'frequency');
          const avg = fd.reduce((acc, v) => acc + v, 0) / Math.max(1, fd.length);
          if (avg > 0.025) {
            hasLiveSignal = true;
            rawBars = fd;
          }
        }
      }

      const midY = height / 2;
      const minBarH = isScrolling ? 4 : 3.5;
      const maxBarH = Math.max(minBarH + 2, height - (isScrolling ? 3 : 2));

      if (isScrolling) {
        // If no live analyser signal exists yet (e.g. mic blocked or initializing),
        // gently feed a subtle calm breathing wave so the user sees recording is active.
        if (!isMuted && !prefersReduced && !analyser && now - lastSamplePush >= 62) {
          lastSamplePush = now;
          const synthetic =
            fallbackEnergy > 0.02
              ? Math.max(0.14, Math.min(1, fallbackEnergy * 1.15))
              : 0.18 +
                0.22 * Math.abs(Math.sin(elapsedSec * 3.1)) +
                0.14 * Math.abs(Math.sin(elapsedSec * 6.4 + 1.1));
          history.shift();
          history.push(synthetic);
        } else if (isMuted && !prefersReduced && now - lastSamplePush >= 90) {
          lastSamplePush = now;
          history.shift();
          history.push(0.06);
        }

        // Subtle center baseline rule
        ctx.fillStyle = palette.track;
        ctx.fillRect(0, midY - 0.5, width, 1);

        const barW = Math.max(2.2, Math.min(3, (width / resolvedBars) * 0.56));
        const gap = (width - barW * resolvedBars) / Math.max(1, resolvedBars - 1);
        const grad = ctx.createLinearGradient(0, 0, width, 0);
        grad.addColorStop(0, palette.end);
        grad.addColorStop(1, palette.start);

        const activeSeries = prefersReduced ? smoothed : history;
        for (let i = 0; i < resolvedBars; i += 1) {
          const val = activeSeries[i] ?? 0.14;
          const h = Math.max(minBarH, Math.min(maxBarH, minBarH + val * (maxBarH - minBarH)));
          const x = i * (barW + gap);
          const y = midY - h / 2;
          // Gentle fade-in across the oldest 20% of bars
          const fade = Math.min(1, (i + 1) / Math.max(4, resolvedBars * 0.22));
          ctx.globalAlpha = 0.42 + 0.58 * fade;
          ctx.fillStyle = grad;
          drawRoundBar(x, y, barW, h, barW / 2);
        }
        ctx.globalAlpha = 1;

        // Subtle live playhead indicator on the trailing edge
        if (!isMuted) {
          const headX = width - barW * 0.6;
          ctx.fillStyle = isHania
            ? dark
              ? 'rgba(255,148,184,0.85)'
              : 'rgba(224,77,130,0.8)'
            : dark
              ? 'rgba(255,196,107,0.88)'
              : 'rgba(234,106,26,0.82)';
          drawRoundBar(headX, 2, 1.5, height - 4, 1);
        }
      } else {
        const targetBars = prefersReduced
          ? buildAmbientWaveformBars(resolvedBars, 0.7, isMuted ? 0.06 : 0.26)
          : isMuted
            ? new Array<number>(resolvedBars).fill(0.06)
            : hasLiveSignal && rawBars
              ? rawBars
              : buildAmbientWaveformBars(
                  resolvedBars,
                  elapsedSec,
                  fallbackEnergy > 0.02 ? 0.2 + fallbackEnergy * 0.78 : 0.34,
                );

        smoothed = smoothWaveformBars(smoothed, targetBars, 0.56, 0.22);

        const gap = variant === 'pill' ? 2.5 : 3;
        const maxTotalW = width - 2;
        const barW = Math.max(2, Math.min(3.2, (maxTotalW - gap * (resolvedBars - 1)) / resolvedBars));
        const totalW = barW * resolvedBars + gap * (resolvedBars - 1);
        const offsetX = (width - totalW) / 2;

        const grad = ctx.createLinearGradient(0, 0, 0, height);
        grad.addColorStop(0, palette.start);
        grad.addColorStop(1, palette.end);
        ctx.fillStyle = grad;

        for (let i = 0; i < resolvedBars; i += 1) {
          const val = smoothed[i] ?? 0.08;
          const h = Math.max(minBarH, Math.min(maxBarH, minBarH + val * (maxBarH - minBarH)));
          const x = offsetX + i * (barW + gap);
          const y = midY - h / 2;
          ctx.globalAlpha = isMuted ? 0.45 : 0.72 + val * 0.28;
          drawRoundBar(x, y, barW, h, barW / 2);
        }
        ctx.globalAlpha = 1;
      }

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', resize);
    };
  }, [active, analyserRef, barCount, fallbackLevelRef, reduceMotion, variant]);

  return (
    <canvas
      ref={canvasRef}
      data-testid={testId}
      data-audio-active={active && !muted ? 'true' : 'false'}
      aria-hidden="true"
      className={className}
    />
  );
};
