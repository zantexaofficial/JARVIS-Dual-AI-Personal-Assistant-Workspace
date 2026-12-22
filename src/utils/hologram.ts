export interface SpherePoint3D {
  x: number;
  y: number;
  z: number;
  lat: number;
  lon: number;
}

export interface HologramShard {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  length: number;
  layer: 0 | 1 | 2;
  seed: number;
}

export interface ProjectedPoint2D {
  sx: number;
  sy: number;
  scale: number;
  z: number;
}

export type HologramState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking';

export interface TimeDomainMetrics {
  rms: number;
  peak: number;
  wave: number[];
}

export interface AudioSpectrumResult {
  bands: number[];
  rms: number;
  peak: number;
  hasLiveSignal: boolean;
}

/**
 * Generates evenly distributed points on a unit sphere using a golden-angle Fibonacci lattice.
 */
export function generateFibonacciSpherePoints(count: number): SpherePoint3D[] {
  const safeCount = Math.max(1, Math.floor(count));
  const points: SpherePoint3D[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < safeCount; i++) {
    const y = safeCount === 1 ? 0 : 1 - (i / (safeCount - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    const x = Math.cos(theta) * r;
    const z = Math.sin(theta) * r;
    points.push({
      x,
      y,
      z,
      lat: Math.asin(Math.max(-1, Math.min(1, y))),
      lon: Math.atan2(z, x),
    });
  }
  return points;
}

/**
 * Generates deterministic 3D holographic chord shards around and across the sphere shell.
 */
export function generateHologramShards(count: number): HologramShard[] {
  const safeCount = Math.max(8, Math.floor(count));
  const points = generateFibonacciSpherePoints(safeCount);
  return points.map((pt, i) => {
    const hashA = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    const fracA = hashA - Math.floor(hashA);
    const hashB = Math.sin(i * 39.3468 + 11.135) * 24634.6345;
    const fracB = hashB - Math.floor(hashB);

    // Blend radial outward vector with tangential swirl vector for fragmented HUD arcs
    const swirlScale = 0.72 + fracA * 0.45;
    const radScale = 0.14 + fracB * 0.34;
    const tx = -pt.z;
    const ty = (fracA - 0.5) * 0.55;
    const tz = pt.x;

    const vx = pt.x * radScale + tx * swirlScale;
    const vy = pt.y * radScale + ty * swirlScale;
    const vz = pt.z * radScale + tz * swirlScale;
    const len = Math.max(1e-5, Math.hypot(vx, vy, vz));

    return {
      x: pt.x,
      y: pt.y,
      z: pt.z,
      dx: vx / len,
      dy: vy / len,
      dz: vz / len,
      length: 0.08 + fracB * 0.22,
      layer: (i % 3) as 0 | 1 | 2,
      seed: fracA,
    };
  });
}

/**
 * Rotates a 3D point around Y then X and projects it with perspective onto 2D screen space.
 */
export function projectPoint3D(
  x: number,
  y: number,
  z: number,
  rotY: number,
  rotX: number,
  radius: number,
  fov: number,
  cx: number,
  cy: number,
): ProjectedPoint2D {
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const x1 = x * cosY - z * sinY;
  const z1 = x * sinY + z * cosY;

  const cosX = Math.cos(rotX);
  const sinX = Math.sin(rotX);
  const y2 = y * cosX - z1 * sinX;
  const z2 = y * sinX + z1 * cosX;

  const worldZ = z2 * radius;
  const denom = Math.max(40, fov + worldZ);
  const scale = fov / denom;
  return {
    sx: cx + x1 * radius * scale,
    sy: cy + y2 * radius * scale,
    scale,
    z: z2,
  };
}

/**
 * Extracts normalized RMS loudness, peak deflection, and centered waveform samples from Web Audio time-domain bytes.
 */
export function computeTimeDomainMetrics(
  timeBytes: ArrayLike<number> | null,
  sampleOutCount = 32,
): TimeDomainMetrics {
  const waveLen = Math.max(8, sampleOutCount);
  const wave = new Array<number>(waveLen).fill(0);
  if (!timeBytes || timeBytes.length === 0) {
    return { rms: 0, peak: 0, wave };
  }

  let sumSq = 0;
  let peak = 0;
  const n = timeBytes.length;
  for (let i = 0; i < n; i++) {
    const centered = (timeBytes[i] - 128) / 128;
    const abs = Math.abs(centered);
    if (abs > peak) peak = abs;
    sumSq += centered * centered;
  }

  for (let j = 0; j < waveLen; j++) {
    const idx = Math.min(n - 1, Math.floor((j / waveLen) * n));
    wave[j] = (timeBytes[idx] - 128) / 128;
  }

  const rms = Math.min(1, Math.sqrt(sumSq / n) * 2.8);
  return {
    rms,
    peak: Math.min(1, peak * 1.35),
    wave,
  };
}

/**
 * Maps real Web Audio FFT + time-domain data (with organic standby cadence when idle)
 * into normalized band energies in [0, 1].
 */
export function computeAudioSpectrumEnergy(
  freqBytes: ArrayLike<number> | null,
  bands: number,
  phase: number,
  state: HologramState,
  micLevel = 0,
  timeBytes: ArrayLike<number> | null = null,
): number[] {
  return mergeSpectrumWithWaveform(freqBytes, timeBytes, bands, phase, state, micLevel).bands;
}

export function mergeSpectrumWithWaveform(
  freqBytes: ArrayLike<number> | null,
  timeBytes: ArrayLike<number> | null,
  bands: number,
  phase: number,
  state: HologramState,
  micLevel = 0,
): AudioSpectrumResult {
  const count = Math.max(8, bands);
  const out = new Array<number>(count);
  const td = computeTimeDomainMetrics(timeBytes, count);

  let maxFreq = 0;
  if (freqBytes && freqBytes.length > 0) {
    const usable = Math.min(freqBytes.length, 96);
    for (let i = 0; i < usable; i++) {
      if (freqBytes[i] > maxFreq) maxFreq = freqBytes[i];
    }
  }

  const liveLevel = Math.max(micLevel, td.rms, maxFreq / 255);
  const hasLiveSignal = maxFreq > 3 || td.rms > 0.015 || micLevel > 0.02;

  for (let i = 0; i < count; i++) {
    const normIdx = i / count;
    const angle = normIdx * Math.PI * 2;
    let base = 0.07;

    if (state === 'idle') {
      base =
        0.07 +
        0.05 * Math.sin(angle * 3 + phase * 1.05) +
        0.03 * Math.cos(angle * 5 - phase * 0.65);
    } else if (state === 'connecting') {
      const sweep = Math.pow(Math.max(0, Math.cos(angle - phase * 3.6)), 4);
      base = 0.14 + 0.5 * sweep;
    } else if (state === 'thinking') {
      const w1 = 0.5 + 0.5 * Math.sin(angle * 4 - phase * 3.8);
      const w2 = 0.5 + 0.5 * Math.cos(angle * 7 + phase * 2.5);
      base = 0.18 + 0.44 * w1 * w2;
    } else if (state === 'listening') {
      const tdDelta = Math.abs(td.wave[i] ?? 0);
      base =
        0.1 +
        Math.max(micLevel, td.rms) * 0.45 +
        tdDelta * 0.35 +
        0.08 * Math.sin(angle * 5 + phase * 2.2) * (0.35 + micLevel);
    } else if (state === 'speaking') {
      const waveFallback =
        0.42 +
        0.3 * Math.sin(angle * 4 + phase * 5.1) +
        0.2 * Math.cos(angle * 6 - phase * 3.6);
      base = hasLiveSignal ? 0.16 : 0.22 + 0.36 * waveFallback;
    }

    if (hasLiveSignal && (state === 'speaking' || state === 'listening' || maxFreq > 3 || td.rms > 0.02)) {
      const half = count / 2;
      const symPos = i < half ? i / half : (count - i) / half;
      const freqLen = freqBytes?.length ?? 0;
      const usableBins = Math.max(1, Math.min(freqLen, 84));
      const binIdx = freqLen > 0 ? Math.min(freqLen - 1, Math.floor(symPos * usableBins)) : 0;
      const fftVal = freqLen > 0 && freqBytes ? Math.pow((freqBytes[binIdx] || 0) / 255, 0.78) : 0;
      const waveVal = Math.abs(td.wave[i] ?? 0) * 1.15;
      const combined = Math.max(fftVal * 0.96, waveVal * 0.85, td.rms * 0.55);
      base = Math.max(base * 0.35, combined);
    }

    out[i] = Math.max(0, Math.min(1, base));
  }

  return {
    bands: out,
    rms: Math.max(td.rms, liveLevel * 0.8),
    peak: Math.max(td.peak, liveLevel),
    hasLiveSignal,
  };
}
