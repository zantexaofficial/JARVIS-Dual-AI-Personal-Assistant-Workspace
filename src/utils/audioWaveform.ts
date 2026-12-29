/**
 * Pure audio waveform math & recording duration utilities for voice input modes.
 * Kept free of DOM/React dependencies so all calculations are fast and unit-testable.
 */

export function formatRecordingDuration(elapsedSeconds: number): string {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) {
    return '00:00';
  }
  const total = Math.floor(elapsedSeconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Extracts normalized [0..1] bar heights from either Web Audio frequency data
 * (0..255) or time-domain waveform samples (0..255 centered at 128).
 */
export function computeWaveformLevels(
  samples: ArrayLike<number> | null | undefined,
  barCount: number,
  mode: 'frequency' | 'time' = 'frequency',
): number[] {
  const count = Math.max(0, Math.floor(barCount));
  if (count === 0) return [];
  if (!samples || samples.length === 0) {
    return new Array<number>(count).fill(0);
  }

  const out = new Array<number>(count);

  if (mode === 'time') {
    const len = samples.length;
    const bucketSize = len / count;
    for (let i = 0; i < count; i += 1) {
      const start = Math.floor(i * bucketSize);
      const end = Math.min(len, Math.max(start + 1, Math.floor((i + 1) * bucketSize)));
      let sumSq = 0;
      let peak = 0;
      const span = end - start;
      for (let j = start; j < end; j += 1) {
        const centered = ((samples[j] ?? 128) - 128) / 128;
        const abs = Math.abs(centered);
        sumSq += centered * centered;
        if (abs > peak) peak = abs;
      }
      const rms = Math.sqrt(sumSq / span);
      // Soft knee boost so normal conversational speech clearly animates the bars
      const boosted = Math.pow(Math.min(1, rms * 2.4 + peak * 0.45), 0.82);
      out[i] = clampUnit(boosted);
    }
    return out;
  }

  // Focus on human voice energy bins (skip extreme upper hiss above ~75% of bins)
  const usableLen = Math.max(1, Math.floor(samples.length * 0.78));
  const step = usableLen / count;
  for (let i = 0; i < count; i += 1) {
    const start = Math.floor(i * step);
    const end = Math.min(usableLen, Math.max(start + 1, Math.floor((i + 1) * step)));
    let sum = 0;
    let peak = 0;
    for (let j = start; j < end; j += 1) {
      const v = clampUnit((samples[j] ?? 0) / 255);
      sum += v;
      if (v > peak) peak = v;
    }
    const avg = sum / (end - start);
    const combined = avg * 0.65 + peak * 0.35;
    out[i] = clampUnit(Math.pow(combined, 0.88) * 1.12);
  }
  return out;
}

/**
 * Computes a single normalized level [0..1] suitable for a scrolling voice-memo timeline.
 */
export function computeScrollingWaveformSample(
  levels: ArrayLike<number> | null | undefined,
  gain = 1.28,
): number {
  if (!levels || levels.length === 0) return 0;
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < levels.length; i += 1) {
    const v = clampUnit(levels[i] ?? 0);
    sumSq += v * v;
    if (v > peak) peak = v;
  }
  const rms = Math.sqrt(sumSq / levels.length);
  return clampUnit((rms * 0.65 + peak * 0.35) * gain);
}

/**
 * Smoothly interpolates bar heights with faster attack and gentle release.
 */
export function smoothWaveformBars(
  prev: number[],
  next: number[],
  attack = 0.54,
  release = 0.2,
): number[] {
  const len = next.length;
  const result = new Array<number>(len);
  for (let i = 0; i < len; i += 1) {
    const target = clampUnit(next[i] ?? 0);
    const current = clampUnit(prev[i] ?? 0);
    const rate = target > current ? attack : release;
    result[i] = clampUnit(current + (target - current) * rate);
  }
  return result;
}

/**
 * Calm symmetrical breathing bars used when audio analyser data is muted or unavailable.
 */
export function buildAmbientWaveformBars(
  barCount: number,
  phaseSec: number,
  energy = 0.24,
): number[] {
  const count = Math.max(0, Math.floor(barCount));
  if (count === 0) return [];
  const amp = clampUnit(energy);
  const center = (count - 1) / 2;
  const out = new Array<number>(count);
  for (let i = 0; i < count; i += 1) {
    const dist = center > 0 ? Math.abs(i - center) / center : 0;
    const envelope = Math.max(0.28, Math.cos(dist * Math.PI * 0.48));
    const wave =
      0.55 +
      0.3 * Math.sin(phaseSec * 3.1 + i * 0.58) +
      0.15 * Math.sin(phaseSec * 5.2 - i * 0.37);
    out[i] = clampUnit(0.08 + wave * envelope * amp);
  }
  return out;
}

/**
 * Cleanly combines pre-existing composer draft text with finalized & interim speech transcripts.
 */
export function mergeDictationDraft(
  baseDraft: string,
  finalSegment: string,
  interimSegment = '',
): string {
  const parts = [baseDraft.trim(), finalSegment.trim(), interimSegment.trim()].filter(Boolean);
  return parts.join(' ');
}
