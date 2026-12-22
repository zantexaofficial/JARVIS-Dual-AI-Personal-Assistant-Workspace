import React, { useEffect, useMemo, useRef } from 'react';
import type { AssistantId } from '../types.ts';
import {
  generateFibonacciSpherePoints,
  generateHologramShards,
  mergeSpectrumWithWaveform,
  projectPoint3D,
  type HologramState,
} from '../utils/hologram.ts';

interface HologramCanvasProps {
  assistant: AssistantId;
  assistantLabel?: string;
  state: HologramState;
  micLevel: number;
  muted?: boolean;
  inputAnalyserRef: React.MutableRefObject<AnalyserNode | null>;
  outputAnalyserRef: React.MutableRefObject<AnalyserNode | null>;
  pulseNonce?: number;
  onClick?: () => void;
}

interface FloatingSpark {
  angle: number;
  radius: number;
  yOffset: number;
  speed: number;
  size: number;
  phase: number;
}

function readAnalyserPeak(
  analyser: AnalyserNode | null,
  freqOut: Uint8Array<ArrayBuffer>,
  timeOut: Uint8Array<ArrayBuffer>,
): { hasSignal: boolean; level: number } {
  if (!analyser) return { hasSignal: false, level: 0 };
  const bins = Math.min(analyser.frequencyBinCount, freqOut.length);
  analyser.getByteFrequencyData(freqOut);
  analyser.getByteTimeDomainData(timeOut);

  let freqMax = 0;
  for (let i = 0; i < bins; i++) {
    if (freqOut[i] > freqMax) freqMax = freqOut[i];
  }
  let tdDev = 0;
  for (let i = 0; i < timeOut.length; i++) {
    const d = Math.abs(timeOut[i] - 128);
    if (d > tdDev) tdDev = d;
  }
  const level = Math.max(freqMax / 255, tdDev / 128);
  return { hasSignal: freqMax > 3 || tdDev > 2, level };
}

export const HologramCanvas: React.FC<HologramCanvasProps> = ({
  assistant,
  assistantLabel,
  state,
  micLevel,
  muted = false,
  inputAnalyserRef,
  outputAnalyserRef,
  pulseNonce = 0,
  onClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  const assistantRef = useRef(assistant);
  const micRef = useRef(micLevel);
  const mutedRef = useRef(muted);
  const pulseRef = useRef(0);

  stateRef.current = state;
  assistantRef.current = assistant;
  micRef.current = micLevel;
  mutedRef.current = muted;

  useEffect(() => {
    if (pulseNonce > 0) {
      pulseRef.current = 1;
    }
  }, [pulseNonce]);

  const spherePoints = useMemo(() => generateFibonacciSpherePoints(160), []);
  const hullShards = useMemo(() => generateHologramShards(210), []);
  const sparks = useMemo<FloatingSpark[]>(
    () =>
      Array.from({ length: 32 }, (_, i) => ({
        angle: (i / 32) * Math.PI * 2,
        radius: 0.9 + ((i * 17) % 13) * 0.048,
        yOffset: (((i * 29) % 24) - 12) * 0.065,
        speed: 0.22 + ((i * 13) % 9) * 0.045,
        size: 0.9 + (i % 4) * 0.55,
        phase: i * 0.67,
      })),
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      (document.documentElement.classList.contains('reduce-motion') ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    let rafId = 0;
    let lastTime = performance.now();
    let lastDrawTime = 0;
    let phase = 0;
    let rotY = 0.35;
    let smoothLevel = 0;
    let smoothPeak = 0;

    const spectrumCount = 64;
    const smoothedBands = new Float32Array(spectrumCount);
    const outFreq = new Uint8Array(256);
    const outTime = new Uint8Array(256);
    const inFreq = new Uint8Array(256);
    const inTime = new Uint8Array(256);
    let lastActiveAttr = '';

    // Pre-allocated projection buckets to avoid GC churn & reduce canvas draw calls >20x
    const frontNodesX: number[] = [];
    const frontNodesY: number[] = [];

    const drawFrame = (now: number) => {
      if (lastDrawTime !== 0 && now - lastDrawTime < 40) {
        if (!reduceMotion) {
          rafId = requestAnimationFrame(drawFrame);
        }
        return;
      }
      lastDrawTime = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const cssW = canvas.clientWidth || 380;
      const cssH = canvas.clientHeight || 380;
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const curState = stateRef.current;
      const isHania = assistantRef.current === 'hania';
      const curMic = mutedRef.current ? 0 : micRef.current;

      pulseRef.current = Math.max(0, pulseRef.current - dt * 1.35);
      const pulse = pulseRef.current;

      const outProbe = readAnalyserPeak(outputAnalyserRef.current, outFreq, outTime);
      const inProbe = mutedRef.current
        ? { hasSignal: false, level: 0 }
        : readAnalyserPeak(inputAnalyserRef.current, inFreq, inTime);

      const useOutputAudio = outProbe.hasSignal && outProbe.level >= inProbe.level * 0.7;
      const activeFreq = useOutputAudio ? outFreq : inProbe.hasSignal ? inFreq : null;
      const activeTime = useOutputAudio ? outTime : inProbe.hasSignal ? inTime : null;
      const effectiveState: HologramState = useOutputAudio ? 'speaking' : curState;

      const speedMult =
        effectiveState === 'idle'
          ? 0.55
          : effectiveState === 'connecting'
            ? 1.9
            : effectiveState === 'listening'
              ? 1.05 + Math.max(curMic, inProbe.level) * 1.4
              : effectiveState === 'thinking'
                ? 2.25
                : 1.55 + outProbe.level * 1.1;

      if (!reduceMotion) {
        phase += dt * (1.25 + speedMult * 0.75);
        rotY += dt * 0.38 * speedMult;
      }

      const spectrum = mergeSpectrumWithWaveform(
        activeFreq,
        activeTime,
        spectrumCount,
        phase,
        effectiveState,
        Math.max(curMic, inProbe.level),
      );

      let bandSum = 0;
      for (let i = 0; i < spectrumCount; i++) {
        const target = Math.min(1, spectrum.bands[i] + pulse * 0.48);
        smoothedBands[i] += (target - smoothedBands[i]) * Math.min(1, dt * 18 + 0.14);
        bandSum += smoothedBands[i];
      }
      const avgEnergy = bandSum / spectrumCount;
      smoothLevel +=
        (Math.max(curMic, spectrum.rms, avgEnergy) - smoothLevel) * Math.min(1, dt * 14 + 0.12);
      smoothPeak += (Math.max(spectrum.peak, pulse) - smoothPeak) * Math.min(1, dt * 16 + 0.15);

      const nextActiveAttr = spectrum.hasLiveSignal ? 'true' : 'false';
      if (nextActiveAttr !== lastActiveAttr) {
        lastActiveAttr = nextActiveAttr;
        canvas.setAttribute('data-audio-active', nextActiveAttr);
      }

      const whiteHotRgb = isHania ? '255, 240, 246' : '255, 248, 214';
      const brightGoldRgb = isHania ? '255, 168, 198' : '255, 206, 84';
      const amberRgb = isHania ? '242, 110, 152' : '255, 138, 28';
      const emberRgb = isHania ? '168, 44, 86' : '204, 78, 12';
      const hudLineRgb = isHania ? '196, 108, 138' : '178, 116, 46';

      const cx = cssW / 2;
      const cy = cssH / 2;
      const sphereRadius = Math.min(cssW, cssH) * 0.345;
      const liveRadius = sphereRadius * (1 + smoothLevel * 0.09 + pulse * 0.06);
      const fov = sphereRadius * 3.8;
      const rotX = 0.28 + Math.sin(phase * 0.45) * 0.14;

      // 1. Subtle curved radar sweeps matching reference background arcs
      ctx.save();
      const sweepRadius = liveRadius * 1.32;
      const sweepGrad = ctx.createRadialGradient(
        cx - liveRadius * 0.2,
        cy - liveRadius * 0.2,
        liveRadius * 0.65,
        cx,
        cy,
        sweepRadius,
      );
      sweepGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      sweepGrad.addColorStop(0.7, `rgba(${hudLineRgb}, ${0.08 + smoothLevel * 0.06})`);
      sweepGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = sweepGrad;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, sweepRadius, Math.PI * 0.92, Math.PI * 1.56);
      ctx.closePath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, sweepRadius * 1.03, -Math.PI * 0.12, Math.PI * 0.48);
      ctx.closePath();
      ctx.fill();

      // 2. Architectural HUD framing rails & bottom-right miniature reticle
      const framePad = Math.min(cssW, cssH) * 0.045;
      const frameW = cssW - framePad * 2;
      const frameH = cssH - framePad * 2;
      const fx0 = framePad;
      const fy0 = framePad;
      const fx1 = fx0 + frameW;
      const fy1 = fy0 + frameH;

      ctx.strokeStyle = `rgba(${hudLineRgb}, 0.42)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(fx0, fy0 + 8);
      ctx.lineTo(fx0 + frameW * 0.68, fy0 + 8);
      ctx.moveTo(fx0, fy0 + frameH * 0.28);
      ctx.lineTo(fx0 + frameW * 0.24, fy0 + frameH * 0.28);
      ctx.moveTo(fx0 + 18, fy0 + frameH * 0.18);
      ctx.lineTo(fx0 + 18, fy0 + frameH * 0.84);
      ctx.moveTo(fx1 - 46, fy0 + frameH * 0.16);
      ctx.lineTo(fx1 - 8, fy0 + frameH * 0.16);
      ctx.lineTo(fx1 - 8, fy0 + frameH * 0.72);
      ctx.stroke();

      ctx.fillStyle = `rgba(${amberRgb}, 0.22)`;
      ctx.fillRect(fx0, fy0, frameW * 0.66, 6);
      ctx.fillStyle = `rgba(${brightGoldRgb}, ${0.55 + smoothLevel * 0.4})`;
      ctx.fillRect(fx0 + frameW * 0.56, fy0 + 1, 14, 4);

      const dialX = fx1 - 22;
      const dialY = fy1 - 22;
      ctx.strokeStyle = `rgba(${amberRgb}, ${0.38 + smoothLevel * 0.35})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(dialX, dialY, 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(dialX, dialY, 7.5, phase * 0.8, phase * 0.8 + Math.PI * 1.35);
      ctx.strokeStyle = `rgba(${brightGoldRgb}, 0.72)`;
      ctx.stroke();
      ctx.fillStyle = `rgba(${whiteHotRgb}, 0.85)`;
      ctx.beginPath();
      ctx.arc(dialX, dialY, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 3. Ambient deep plasma bloom behind core
      const ambientGrad = ctx.createRadialGradient(cx, cy, liveRadius * 0.04, cx, cy, liveRadius * 1.48);
      ambientGrad.addColorStop(0, `rgba(${whiteHotRgb}, ${0.42 + smoothLevel * 0.32})`);
      ambientGrad.addColorStop(0.22, `rgba(${brightGoldRgb}, ${0.28 + smoothLevel * 0.22})`);
      ambientGrad.addColorStop(0.55, `rgba(${emberRgb}, ${0.14 + smoothLevel * 0.1})`);
      ambientGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = ambientGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, liveRadius * 1.48, 0, Math.PI * 2);
      ctx.fill();

      // Additive blending is commutative (no z-sort needed!)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // 4. Batched Outer Audio Corona Spikes & Staggered Arcs (3 draw calls total)
      ctx.lineCap = 'round';
      const quietSpikes = new Path2D();
      const hotSpikes = new Path2D();
      const arcSegments = new Path2D();
      const arcStep = (Math.PI * 2) / spectrumCount;

      for (let i = 0; i < spectrumCount; i++) {
        const ang = i * arcStep - Math.PI / 2 + rotY * 0.14;
        const energy = smoothedBands[i];
        const innerR = liveRadius * 0.94;
        const spikeLen = 3 + energy * (liveRadius * 0.24) + (i % 4 === 0 ? 4 : 0);
        const x1 = cx + Math.cos(ang) * innerR;
        const y1 = cy + Math.sin(ang) * innerR;
        const x2 = cx + Math.cos(ang) * (innerR + spikeLen);
        const y2 = cy + Math.sin(ang) * (innerR + spikeLen);

        const targetPath = energy > 0.36 ? hotSpikes : quietSpikes;
        targetPath.moveTo(x1, y1);
        targetPath.lineTo(x2, y2);

        if (i % 2 === 0) {
          const arcR = liveRadius * (1.03 + energy * 0.08);
          arcSegments.moveTo(cx + Math.cos(ang) * arcR, cy + Math.sin(ang) * arcR);
          arcSegments.arc(cx, cy, arcR, ang, ang + arcStep * 0.68);
        }
      }

      ctx.strokeStyle = `rgba(${amberRgb}, ${0.32 + smoothLevel * 0.35})`;
      ctx.lineWidth = 1.2 + smoothLevel * 0.9;
      ctx.stroke(quietSpikes);

      ctx.strokeStyle = `rgba(${whiteHotRgb}, ${0.65 + smoothLevel * 0.3})`;
      ctx.lineWidth = 1.8 + smoothLevel * 1.4;
      ctx.stroke(hotSpikes);

      ctx.strokeStyle = `rgba(${brightGoldRgb}, ${0.26 + smoothLevel * 0.38})`;
      ctx.lineWidth = 1.25;
      ctx.stroke(arcSegments);

      // 5. Batched 3D Volumetric Shard-Burst Hull (3 draw calls total)
      const backShardsPath = new Path2D();
      const midShardsPath = new Path2D();
      const hotShardsPath = new Path2D();

      for (let idx = 0; idx < hullShards.length; idx++) {
        const shard = hullShards[idx];
        const band = smoothedBands[idx % spectrumCount];
        const radialPush =
          0.92 +
          shard.layer * 0.045 +
          band * (effectiveState === 'idle' ? 0.09 : 0.23) +
          smoothPeak * 0.08;
        const lenBoost = shard.length * (0.85 + band * 1.65 + pulse * 0.55);

        const pA = projectPoint3D(
          shard.x * radialPush,
          shard.y * radialPush,
          shard.z * radialPush,
          rotY,
          rotX,
          liveRadius,
          fov,
          cx,
          cy,
        );
        const pB = projectPoint3D(
          shard.x * radialPush + shard.dx * lenBoost,
          shard.y * radialPush + shard.dy * lenBoost,
          shard.z * radialPush + shard.dz * lenBoost,
          rotY,
          rotX,
          liveRadius,
          fov,
          cx,
          cy,
        );

        const isFront = pA.z <= 0.12;
        const pTarget =
          isFront && (band > 0.34 || shard.seed > 0.7)
            ? hotShardsPath
            : isFront
              ? midShardsPath
              : backShardsPath;
        pTarget.moveTo(pA.sx, pA.sy);
        pTarget.lineTo(pB.sx, pB.sy);
      }

      ctx.strokeStyle = `rgba(${emberRgb}, ${0.28 + smoothLevel * 0.22})`;
      ctx.lineWidth = 0.85;
      ctx.stroke(backShardsPath);

      ctx.strokeStyle = `rgba(${amberRgb}, ${0.46 + smoothLevel * 0.34})`;
      ctx.lineWidth = 1.25 + smoothLevel * 0.6;
      ctx.stroke(midShardsPath);

      ctx.strokeStyle = `rgba(${whiteHotRgb}, ${0.62 + smoothLevel * 0.34})`;
      ctx.lineWidth = 1.6 + smoothLevel * 1.1;
      ctx.stroke(hotShardsPath);

      // 6. Batched 3D Fibonacci Wireframe Chords & Shimmer Nodes (3 draw calls)
      frontNodesX.length = 0;
      frontNodesY.length = 0;
      const dimNodesPath = new Path2D();
      const hotNodesPath = new Path2D();

      for (let idx = 0; idx < spherePoints.length; idx++) {
        const pt = spherePoints[idx];
        const band = smoothedBands[idx % spectrumCount];
        const ripple =
          0.94 +
          band * (effectiveState === 'idle' ? 0.06 : 0.18) +
          0.03 * Math.sin(pt.lat * 6 + phase * 2.8);
        const proj = projectPoint3D(
          pt.x * ripple,
          pt.y * ripple,
          pt.z * ripple,
          rotY * 1.08,
          rotX,
          liveRadius,
          fov,
          cx,
          cy,
        );
        if (proj.z <= 0.1) {
          frontNodesX.push(proj.sx);
          frontNodesY.push(proj.sy);
        }
        const r = (0.9 + band * 1.4) * proj.scale;
        const target = band > 0.35 && proj.z <= 0.1 ? hotNodesPath : dimNodesPath;
        target.moveTo(proj.sx + r, proj.sy);
        target.arc(proj.sx, proj.sy, r, 0, Math.PI * 2);
      }

      const chordPath = new Path2D();
      for (let i = 0; i < frontNodesX.length; i++) {
        const j = (i + 7) % frontNodesX.length;
        const dx = frontNodesX[i] - frontNodesX[j];
        const dy = frontNodesY[i] - frontNodesY[j];
        if (dx * dx + dy * dy < liveRadius * liveRadius * 0.2) {
          chordPath.moveTo(frontNodesX[i], frontNodesY[i]);
          chordPath.lineTo(frontNodesX[j], frontNodesY[j]);
        }
      }

      ctx.strokeStyle = `rgba(${brightGoldRgb}, ${0.22 + smoothLevel * 0.3})`;
      ctx.lineWidth = 0.7;
      ctx.stroke(chordPath);

      ctx.fillStyle = `rgba(${brightGoldRgb}, ${0.42 + smoothLevel * 0.35})`;
      ctx.fill(dimNodesPath);

      ctx.fillStyle = `rgba(${whiteHotRgb}, ${0.72 + smoothLevel * 0.25})`;
      ctx.fill(hotNodesPath);

      // 7. Tilted 3D Gyroscopic Plasma Crescent Rings (4 batched strokes)
      const drawPlasmaArc = (
        ringR: number,
        tiltX: number,
        tiltZ: number,
        spinOffset: number,
        span: number,
        widthBase: number,
        hot: boolean,
      ) => {
        const segs = 28;
        const cosTZ = Math.cos(tiltZ);
        const sinTZ = Math.sin(tiltZ);
        ctx.beginPath();
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * span + spinOffset;
          const p = projectPoint3D(
            Math.cos(a) * cosTZ,
            Math.cos(a) * sinTZ,
            Math.sin(a),
            rotY * 0.5,
            tiltX,
            ringR,
            fov,
            cx,
            cy,
          );
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.strokeStyle = hot
          ? `rgba(${whiteHotRgb}, ${0.58 + smoothLevel * 0.38})`
          : `rgba(${brightGoldRgb}, ${0.45 + smoothLevel * 0.36})`;
        ctx.lineWidth = widthBase + smoothLevel * 1.8;
        ctx.stroke();
      };

      drawPlasmaArc(liveRadius * 0.56, 1.05, 0.42, phase * 0.7, Math.PI * 1.38, 2.2, true);
      drawPlasmaArc(liveRadius * 0.44, -0.95, -0.62, -phase * 0.95, Math.PI * 1.45, 1.8, false);
      drawPlasmaArc(liveRadius * 0.34, 0.45, 1.1, phase * 1.3, Math.PI * 1.5, 2.4, true);
      drawPlasmaArc(liveRadius * 0.82, 1.25, -0.22, -phase * 0.42, Math.PI * 1.15, 1.4, false);

      // 8. Real-time Circular Voice Oscillograph inside Nucleus Ring
      const wavePoints = 48;
      ctx.beginPath();
      for (let i = 0; i <= wavePoints; i++) {
        const idx = i % wavePoints;
        const ang = (idx / wavePoints) * Math.PI * 2 + phase * 0.35;
        const bandVal = smoothedBands[idx % spectrumCount];
        const amp =
          effectiveState === 'idle'
            ? 0.04 * Math.sin(ang * 4 + phase * 2)
            : (bandVal - 0.12) * 0.24;
        const r = liveRadius * (0.26 + Math.max(-0.08, amp) + smoothLevel * 0.06);
        const px = cx + Math.cos(ang) * r;
        const py = cy + Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = `rgba(${whiteHotRgb}, ${0.58 + smoothLevel * 0.4})`;
      ctx.lineWidth = 1.6 + smoothLevel * 1.5;
      ctx.stroke();

      // 9. White-Hot Molten Hologram Nucleus
      const nucleusRadius = liveRadius * (0.2 + smoothLevel * 0.08 + pulse * 0.05);
      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, nucleusRadius * 1.85);
      coreGrad.addColorStop(0, `rgba(255, 255, 255, ${0.88 + smoothLevel * 0.12})`);
      coreGrad.addColorStop(0.22, `rgba(${whiteHotRgb}, ${0.78 + smoothLevel * 0.2})`);
      coreGrad.addColorStop(0.55, `rgba(${brightGoldRgb}, ${0.38 + smoothLevel * 0.24})`);
      coreGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, nucleusRadius * 1.85, 0, Math.PI * 2);
      ctx.fill();

      // 10. Batched Orbiting Ember Sparks
      const sparksPath = new Path2D();
      for (const sp of sparks) {
        const a = sp.angle + phase * sp.speed;
        const r = liveRadius * sp.radius;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r * 0.62 + sp.yOffset * liveRadius * 0.55;
        sparksPath.moveTo(px + sp.size, py);
        sparksPath.arc(px, py, sp.size, 0, Math.PI * 2);
      }
      ctx.fillStyle = `rgba(${brightGoldRgb}, ${0.65 + smoothLevel * 0.3})`;
      ctx.fill(sparksPath);

      ctx.restore();

      if (!reduceMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [spherePoints, hullShards, sparks, inputAnalyserRef, outputAnalyserRef]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Interactive ${assistantLabel || (assistant === 'hania' ? 'Hania' : 'Jarvis')} hologram`}
      className="jv-focus relative flex h-[300px] w-[300px] cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 sm:h-[390px] sm:w-[390px]"
    >
      <canvas
        ref={canvasRef}
        data-testid="hologram-canvas"
        data-state={state}
        className="h-full w-full"
      />
    </button>
  );
};
