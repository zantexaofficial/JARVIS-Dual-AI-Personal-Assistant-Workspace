import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  accumulateSnowAt,
  applyPointerBreeze,
  carveSnowAt,
  createSnowball,
  createSnowPileHeightmap,
  expandSnowOverTime,
  lerpHeightmap,
  rollSnowballOnDrift,
  sampleSnowHeightAt,
  smashSnowPile,
  SNOW_MAX_HEIGHT_PX,
  SNOW_MIN_FROST_PX,
  SNOW_PILE_BINS,
  stepSnowballs,
  type AmbientSnowflake,
  type Snowball,
  type SnowBlastParticle,
} from '../utils/winterSnow.ts';

export interface WinterSnowHandle {
  triggerBlizzard: () => void;
  triggerSmash: () => void;
  triggerTypingTremor: () => void;
  fastForwardSnow: (seconds: number) => void;
}

interface WinterSnowStageProps {
  enabled: boolean;
  isDark: boolean;
  reduceMotion: boolean;
  composerRef: React.RefObject<HTMLDivElement | null>;
  stageRef: React.RefObject<HTMLElement | null>;
  snowHandleRef: React.RefObject<WinterSnowHandle | null>;
}

const DRIFT_CANVAS_TOP_PAD = 156;
const DRIFT_CANVAS_SIDE_PAD = 16;
const DRIFT_CANVAS_HEIGHT = 178;
const MAX_SNOWBALLS = 9;

function createFlake(width: number, height: number, randomY: boolean): AmbientSnowflake {
  const roll = Math.random();
  const layer: AmbientSnowflake['layer'] = roll < 0.44 ? 'far' : roll < 0.86 ? 'mid' : 'near';
  const radius =
    layer === 'far'
      ? 1.0 + Math.random() * 0.75
      : layer === 'mid'
        ? 1.75 + Math.random() * 1.15
        : 2.9 + Math.random() * 1.45;
  const speed =
    layer === 'far'
      ? 0.36 + Math.random() * 0.34
      : layer === 'mid'
        ? 0.62 + Math.random() * 0.56
        : 0.92 + Math.random() * 0.64;

  return {
    x: Math.random() * Math.max(320, width),
    y: randomY ? Math.random() * Math.max(240, height) : -14 - Math.random() * 34,
    vx: (Math.random() - 0.5) * 0.28,
    vy: speed,
    radius,
    alpha:
      layer === 'far'
        ? 0.34 + Math.random() * 0.28
        : layer === 'mid'
          ? 0.52 + Math.random() * 0.34
          : 0.42 + Math.random() * 0.32,
    swayPhase: Math.random() * Math.PI * 2,
    swayAmp: layer === 'far' ? 0.16 : layer === 'mid' ? 0.28 : 0.38,
    swayFreq: 0.011 + Math.random() * 0.014,
    rot: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 0.025,
    layer,
  };
}

function createPowderyStipplePattern(isDark: boolean): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = 128;
  tile.height = 128;
  const ctx = tile.getContext('2d');
  if (!ctx) return null;

  // Extra-fine micro-stipple texture matching Claude's silky powdery watercolor grain
  for (let i = 0; i < 760; i++) {
    const s1 = Math.sin(i * 12.9898 + 1.17) * 43758.5453;
    const s2 = Math.sin(i * 78.233 + 3.41) * 24634.6345;
    const s3 = Math.sin(i * 45.164 + 8.19) * 19283.4712;
    const rx = (s1 - Math.floor(s1)) * 128;
    const ry = (s2 - Math.floor(s2)) * 128;
    const rf = s3 - Math.floor(s3);
    const radius = 0.42 + rf * 0.72;
    const isLightGrain = i % 2 === 0;

    ctx.fillStyle = isDark
      ? isLightGrain
        ? `rgba(255, 255, 255, ${(0.07 + rf * 0.16).toFixed(3)})`
        : `rgba(155, 198, 242, ${(0.08 + rf * 0.14).toFixed(3)})`
      : isLightGrain
        ? `rgba(255, 255, 255, ${(0.34 + rf * 0.36).toFixed(3)})`
        : `rgba(176, 206, 238, ${(0.1 + rf * 0.17).toFixed(3)})`;

    ctx.beginPath();
    ctx.arc(rx, ry, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  return tile;
}

function createNearFlakeSprite(colorRgb: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const size = 28;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext('2d');
  if (!ctx) return null;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 1.2, half, half, half - 1);
  grad.addColorStop(0, `rgba(${colorRgb}, 1)`);
  grad.addColorStop(0.55, `rgba(${colorRgb}, 0.48)`);
  grad.addColorStop(1, `rgba(${colorRgb}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(half, half, half - 1, 0, Math.PI * 2);
  ctx.fill();
  return tile;
}

function drawLayeredSnowflake(
  ctx: CanvasRenderingContext2D,
  flake: AmbientSnowflake,
  colorRgb: string,
  nearSprite: HTMLCanvasElement | null,
) {
  const enterAlpha = flake.y < 52 ? Math.max(0, Math.min(1, (flake.y + 18) / 70)) : 1;
  const effAlpha = flake.alpha * enterAlpha;
  if (effAlpha <= 0.01) return;

  if (flake.layer === 'near') {
    const drawR = flake.radius * 1.32;
    if (nearSprite) {
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = effAlpha;
      ctx.drawImage(nearSprite, flake.x - drawR, flake.y - drawR, drawR * 2, drawR * 2);
      ctx.globalAlpha = prevAlpha;
      return;
    }
    ctx.fillStyle = `rgba(${colorRgb}, ${(effAlpha * 0.72).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.fillStyle = `rgba(${colorRgb}, ${effAlpha.toFixed(3)})`;
  if (flake.layer === 'far') {
    ctx.beginPath();
    ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  // Soft organic snow speck for mid-plane
  ctx.save();
  ctx.translate(flake.x, flake.y);
  ctx.rotate(flake.rot);
  const r = flake.radius;
  ctx.beginPath();
  ctx.moveTo(-r * 0.88, -r * 0.25);
  ctx.quadraticCurveTo(-r * 0.15, -r * 1.0, r * 0.84, -r * 0.32);
  ctx.quadraticCurveTo(r * 0.96, r * 0.44, r * 0.2, r * 0.88);
  ctx.quadraticCurveTo(-r * 0.78, r * 0.7, -r * 0.88, -r * 0.25);
  ctx.fill();
  ctx.restore();
}

function drawTexturedSnowball(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  isDark: boolean,
  pattern: CanvasPattern | null,
) {
  ctx.save();

  // Subtle soft contact shadow directly under the snowball
  const shadowGrad = ctx.createRadialGradient(
    cx + radius * 0.08,
    cy + radius * 0.76,
    radius * 0.15,
    cx + radius * 0.08,
    cy + radius * 0.76,
    radius * 1.02,
  );
  shadowGrad.addColorStop(
    0,
    isDark ? 'rgba(110, 155, 210, 0.24)' : 'rgba(130, 166, 208, 0.24)',
  );
  shadowGrad.addColorStop(1, 'rgba(130, 166, 208, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(cx + radius * 0.06, cy + radius * 0.74, radius * 0.95, radius * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  // Clip circle with soft irregular edge
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  // Spherical directional illumination (upper-left bright cream highlight -> cool icy bottom-right crescent)
  const sphereGrad = ctx.createRadialGradient(
    cx - radius * 0.34,
    cy - radius * 0.34,
    radius * 0.14,
    cx + radius * 0.16,
    cy + radius * 0.18,
    radius * 1.24,
  );
  if (isDark) {
    sphereGrad.addColorStop(0, '#FFFFFF');
    sphereGrad.addColorStop(0.5, '#DFEDFD');
    sphereGrad.addColorStop(0.84, '#B5CEE9');
    sphereGrad.addColorStop(1, '#8BAAD0');
  } else {
    sphereGrad.addColorStop(0, '#FFFFFF');
    sphereGrad.addColorStop(0.52, '#F5F9FE');
    sphereGrad.addColorStop(0.85, '#E1ECF8');
    sphereGrad.addColorStop(1, '#CEDFF3');
  }
  ctx.fillStyle = sphereGrad;
  ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);

  // Rotate powdery grain texture with snowball rotation so rolling feels physically real!
  if (pattern) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.fillStyle = pattern;
    ctx.fillRect(-radius - 4, -radius - 4, radius * 2 + 8, radius * 2 + 8);
    ctx.restore();
  }

  // Feathery soft inner-edge glow without a crisp border line
  ctx.strokeStyle = isDark ? 'rgba(240, 249, 255, 0.22)' : 'rgba(255, 255, 255, 0.48)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(1, radius - 0.8), 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

export const WinterSnowOverlay: React.FC<WinterSnowStageProps> = ({
  enabled,
  isDark,
  reduceMotion,
  composerRef,
  stageRef,
  snowHandleRef,
}) => {
  const stageCanvasRef = useRef<HTMLCanvasElement>(null);
  const driftCanvasRef = useRef<HTMLCanvasElement>(null);

  const heightsRef = useRef<number[]>(createSnowPileHeightmap(SNOW_PILE_BINS));
  const displayHeightsRef = useRef<number[]>(heightsRef.current.slice());
  const lastRenderedHeightsRef = useRef<number[]>([]);
  const snowballsRef = useRef<Snowball[]>([]);
  const flakesRef = useRef<AmbientSnowflake[]>([]);
  const particlesRef = useRef<SnowBlastParticle[]>([]);
  const stippleTileRef = useRef<{ dark: boolean; tile: HTMLCanvasElement } | null>(null);
  const nearFlakeSpriteRef = useRef<{ dark: boolean; sprite: HTMLCanvasElement } | null>(null);
  const cachedDriftPatternRef = useRef<{ ctx: CanvasRenderingContext2D; dark: boolean; pattern: CanvasPattern | null } | null>(null);

  const pointerRef = useRef<{ x: number; y: number; vx: number; vy: number; inside: boolean }>({
    x: -999,
    y: -999,
    vx: 0,
    vy: 0,
    inside: false,
  });
  const dragBallRef = useRef<{
    ballId: string;
    movedDist: number;
    lastCompX: number;
    lastCompY: number;
    vxSmooth: number;
    vySmooth: number;
    lastMoveAt: number;
  } | null>(null);

  const lastCarveAtRef = useRef(0);
  const blizzardUntilRef = useRef(0);
  const shakePowerRef = useRef(0);
  const driftDirtyRef = useRef(true);
  const lastDriftWidthRef = useRef(0);
  const [hoverInteractive, setHoverInteractive] = useState<'grab' | 'grabbing' | null>(null);

  const spawnBurstParticles = useCallback(
    (stageX: number, stageY: number, count: number, spreadSpeed: number = 3.2) => {
      const next = particlesRef.current;
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI * Math.random() + (Math.random() - 0.5) * 1.15;
        const speed = (0.55 + Math.random() * 1.25) * spreadSpeed;
        const tints: SnowBlastParticle['tint'][] = ['ice', 'frost', 'sparkle'];
        next.push({
          x: stageX + (Math.random() - 0.5) * 14,
          y: stageY + (Math.random() - 0.5) * 8,
          vx: Math.cos(angle) * speed + (Math.random() - 0.5) * 1.1,
          vy: Math.sin(angle) * speed - 0.7 - Math.random() * 1.4,
          radius: 1.5 + Math.random() * 2.8,
          alpha: 0.76 + Math.random() * 0.22,
          life: 0,
          maxLife: 24 + Math.random() * 26,
          spin: (Math.random() - 0.5) * 0.2,
          rot: Math.random() * Math.PI * 2,
          tint: tints[i % tints.length],
        });
      }
      const cap = typeof window !== 'undefined' && window.innerWidth < 768 ? 110 : 260;
      if (next.length > cap) {
        next.splice(0, next.length - cap);
      }
    },
    [],
  );

  const triggerBlizzard = useCallback(() => {
    if (!enabled) return;
    blizzardUntilRef.current = performance.now() + 3600;
    let nextH = heightsRef.current;
    for (let i = 0; i < 7; i++) {
      nextH = accumulateSnowAt(nextH, Math.random(), 2.8, 7);
    }
    heightsRef.current = nextH;
    driftDirtyRef.current = true;

    const stageEl = stageRef.current;
    if (stageEl) {
      const rect = stageEl.getBoundingClientRect();
      for (let i = 0; i < 42; i++) {
        flakesRef.current.push({
          ...createFlake(rect.width, rect.height, false),
          x: Math.random() * rect.width,
          y: Math.random() * rect.height * 0.55,
          vx: 1.3 + Math.random() * 1.9,
          vy: 1.7 + Math.random() * 2.2,
        });
      }
      if (flakesRef.current.length > 210) {
        flakesRef.current.splice(0, flakesRef.current.length - 210);
      }
    }
  }, [enabled, stageRef]);

  const triggerSmash = useCallback(() => {
    if (!enabled) return;
    const composerEl = composerRef.current;
    const stageEl = stageRef.current;
    const { heights, displacedMass } = smashSnowPile(heightsRef.current);
    heightsRef.current = heights;
    displayHeightsRef.current = heights.slice();
    const hadBalls = snowballsRef.current.slice();
    snowballsRef.current = [];
    driftDirtyRef.current = true;
    shakePowerRef.current = Math.max(shakePowerRef.current, 10);

    if (composerEl && stageEl) {
      const sRect = stageEl.getBoundingClientRect();
      const cRect = composerEl.getBoundingClientRect();
      const relLeft = cRect.left - sRect.left;
      const relTop = cRect.top - sRect.top;
      const burstCount = Math.min(72, Math.max(22, Math.round(displacedMass * 0.045)));
      for (let i = 0; i < burstCount; i++) {
        const rx = relLeft + 18 + Math.random() * Math.max(40, cRect.width - 36);
        spawnBurstParticles(rx, relTop - 4, 1, 4.2);
      }
      for (const b of hadBalls) {
        spawnBurstParticles(relLeft + b.x, relTop + b.y, 14, 4.5);
      }
    }
  }, [composerRef, enabled, spawnBurstParticles, stageRef]);

  const triggerTypingTremor = useCallback(() => {
    if (!enabled) return;
    const composerEl = composerRef.current;
    const stageEl = stageRef.current;
    const normX = 0.1 + Math.random() * 0.8;
    const hHere = sampleSnowHeightAt(heightsRef.current, normX);
    if (hHere <= SNOW_MIN_FROST_PX + 1.5) return;
    const carved = carveSnowAt(heightsRef.current, normX, 0.032, 1.8, SNOW_MIN_FROST_PX);
    heightsRef.current = carved.heights;
    driftDirtyRef.current = true;
    if (carved.result.removedAmount > 0.3 && composerEl && stageEl) {
      const sRect = stageEl.getBoundingClientRect();
      const cRect = composerEl.getBoundingClientRect();
      spawnBurstParticles(
        cRect.left - sRect.left + normX * cRect.width,
        cRect.top - sRect.top - 4,
        2,
        1.7,
      );
    }
  }, [composerRef, enabled, spawnBurstParticles, stageRef]);

  const fastForwardSnow = useCallback((seconds: number) => {
    if (!enabled || seconds <= 0) return;
    const steps = Math.max(1, Math.min(240, Math.round(seconds * 2)));
    const dtStep = seconds / steps;
    let next = heightsRef.current;
    for (let s = 0; s < steps; s++) {
      next = expandSnowOverTime(next, dtStep, 0.85);
    }
    heightsRef.current = next;
    displayHeightsRef.current = next.slice();
    driftDirtyRef.current = true;
  }, [enabled]);

  useImperativeHandle(
    snowHandleRef,
    () => ({
      triggerBlizzard,
      triggerSmash,
      triggerTypingTremor,
      fastForwardSnow,
    }),
    [fastForwardSnow, triggerBlizzard, triggerSmash, triggerTypingTremor],
  );

  // Interactive snowdrift carving, snowball scooping/rolling/stacking/throwing, and pointer wind
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!enabled || !stageEl) return;

    const getComposerMetrics = () => {
      const composerEl = composerRef.current;
      if (!composerEl) return null;
      const sRect = stageEl.getBoundingClientRect();
      const cRect = composerEl.getBoundingClientRect();
      return { sRect, cRect };
    };

    const findSnowballAt = (compX: number, compY: number): Snowball | null => {
      for (let i = snowballsRef.current.length - 1; i >= 0; i--) {
        const b = snowballsRef.current[i];
        const dist = Math.hypot(compX - b.x, compY - b.y);
        if (dist <= b.radius + 7) return b;
      }
      return null;
    };

    const getSnowSurfaceHit = (clientX: number, clientY: number) => {
      const metrics = getComposerMetrics();
      if (!metrics) return null;
      const { sRect, cRect } = metrics;
      const compX = clientX - cRect.left;
      const compY = clientY - cRect.top;
      if (compX < -10 || compX > cRect.width + 10) return null;
      const normX = Math.max(0, Math.min(1, compX / Math.max(1, cRect.width)));
      const localH = sampleSnowHeightAt(heightsRef.current, normX);
      const topBound = -Math.max(18, localH + 12);
      const bottomBound = 10;
      if (compY >= topBound && compY <= bottomBound && localH > 0.6) {
        return {
          compX,
          compY,
          normX,
          localH,
          compWidth: cRect.width,
          stageX: clientX - sRect.left,
          stageY: cRect.top - sRect.top - Math.min(localH * 0.45, 10),
        };
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' && e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, textarea, select, [role="menu"], [role="menuitem"], [role="listbox"]')) {
        return;
      }
      const metrics = getComposerMetrics();
      if (!metrics) return;
      const { sRect, cRect } = metrics;
      const compX = e.clientX - cRect.left;
      const compY = e.clientY - cRect.top;

      // 1. Grab existing snowball ("gol gol barf ka gola") if clicked!
      const hitBall = findSnowballAt(compX, compY);
      if (hitBall) {
        e.preventDefault();
        snowballsRef.current = snowballsRef.current.map((b) =>
          b.id === hitBall.id ? { ...b, grabbed: true, resting: false, vx: 0, vy: 0 } : b,
        );
        dragBallRef.current = {
          ballId: hitBall.id,
          movedDist: 0,
          lastCompX: compX,
          lastCompY: compY,
          vxSmooth: 0,
          vySmooth: 0,
          lastMoveAt: performance.now(),
        };
        driftDirtyRef.current = true;
        setHoverInteractive('grabbing');
        return;
      }

      // 2. Press on snowdrift -> scoop & start rolling a fresh snowball right under your cursor!
      const hitSnow = getSnowSurfaceHit(e.clientX, e.clientY);
      if (hitSnow) {
        e.preventDefault();
        const carved = carveSnowAt(
          heightsRef.current,
          hitSnow.normX,
          0.075,
          Math.max(7, Math.min(16, hitSnow.localH * 0.65)),
          SNOW_MIN_FROST_PX,
        );
        heightsRef.current = carved.heights;
        const startRadius = Math.max(10.5, Math.min(15.5, 9.5 + carved.result.removedAmount * 0.14));
        const newBall = createSnowball(
          Math.max(startRadius + 4, Math.min(cRect.width - startRadius - 4, hitSnow.compX)),
          -Math.max(4, hitSnow.localH * 0.52) - startRadius * 0.68,
          startRadius,
        );
        newBall.grabbed = true;
        const trimmed =
          snowballsRef.current.length >= MAX_SNOWBALLS
            ? snowballsRef.current.slice(snowballsRef.current.length - MAX_SNOWBALLS + 1)
            : snowballsRef.current.slice();
        snowballsRef.current = [...trimmed, newBall];
        dragBallRef.current = {
          ballId: newBall.id,
          movedDist: 0,
          lastCompX: compX,
          lastCompY: compY,
          vxSmooth: 0,
          vySmooth: 0,
          lastMoveAt: performance.now(),
        };
        driftDirtyRef.current = true;
        shakePowerRef.current = Math.max(shakePowerRef.current, 2.5);
        spawnBurstParticles(hitSnow.stageX, hitSnow.stageY, 10, 2.8);
        setHoverInteractive('grabbing');
        return;
      }

      // 3. Clicking open winter sky spawns a light frost pop & swirls flakes
      const stageX = e.clientX - sRect.left;
      const stageY = e.clientY - sRect.top;
      spawnBurstParticles(stageX, stageY, 11, 3.0);
      for (const f of flakesRef.current) {
        const dx = f.x - stageX;
        const dy = f.y - stageY;
        const d = Math.hypot(dx, dy);
        if (d > 1 && d < 115) {
          const force = (1 - d / 115) * 3.4;
          f.vx += (dx / d) * force;
          f.vy += (dy / d) * force;
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const metrics = getComposerMetrics();
      if (!metrics) return;
      const { sRect, cRect } = metrics;
      const nextX = e.clientX - sRect.left;
      const nextY = e.clientY - sRect.top;
      const prev = pointerRef.current;
      pointerRef.current = {
        x: nextX,
        y: nextY,
        vx: prev.inside ? nextX - prev.x : 0,
        vy: prev.inside ? nextY - prev.y : 0,
        inside: true,
      };

      const compX = e.clientX - cRect.left;
      const compY = e.clientY - cRect.top;

      // Active snowball rolling / dragging!
      const dragging = dragBallRef.current;
      if (dragging) {
        const dx = compX - dragging.lastCompX;
        const dy = compY - dragging.lastCompY;
        dragging.movedDist += Math.hypot(dx, dy);
        dragging.lastCompX = compX;
        dragging.lastCompY = compY;
        dragging.lastMoveAt = performance.now();
        dragging.vxSmooth = dragging.vxSmooth * 0.5 + dx * 0.5;
        dragging.vySmooth = dragging.vySmooth * 0.5 + dy * 0.5;

        const idx = snowballsRef.current.findIndex((b) => b.id === dragging.ballId);
        if (idx >= 0) {
          const current = snowballsRef.current[idx];
          // Check if dragged noticeably high off the rim (stacking/lifting) vs rolling across snow
          const rolled = rollSnowballOnDrift(
            current,
            compX,
            heightsRef.current,
            cRect.width,
            compY,
          );
          heightsRef.current = rolled.heights;
          // Allow lifting higher when user raises cursor cleanly above snowbank so they can stack snowmen!
          const liftedY = Math.min(rolled.ball.y, Math.max(-118 + rolled.ball.radius, compY));
          snowballsRef.current[idx] = { ...rolled.ball, y: liftedY, grabbed: true };
          driftDirtyRef.current = true;

          if (rolled.absorbedMass > 0.25 && Math.random() < 0.55) {
            spawnBurstParticles(nextX, cRect.top - sRect.top - 4, 2, 1.8);
          }
        }
        return;
      }

      // Hover state detection for snowballs / snowdrift
      const overBall = findSnowballAt(compX, compY);
      const hitSnow = getSnowSurfaceHit(e.clientX, e.clientY);
      setHoverInteractive(overBall || hitSnow ? 'grab' : null);

      // Gentle cursor brushing & snowball nudging on hover sweep
      const speed = Math.hypot(pointerRef.current.vx, pointerRef.current.vy);
      if (overBall && speed > 5) {
        overBall.vx += Math.max(-3.6, Math.min(3.6, pointerRef.current.vx * 0.24));
        overBall.resting = false;
        driftDirtyRef.current = true;
      }

      if (hitSnow && speed > 1.4) {
        const now = performance.now();
        if (now - lastCarveAtRef.current > 24) {
          lastCarveAtRef.current = now;
          const power = Math.min(11, 2.5 + speed * 0.34);
          const carved = carveSnowAt(
            heightsRef.current,
            hitSnow.normX,
            0.055,
            power,
            SNOW_MIN_FROST_PX,
          );
          heightsRef.current = carved.heights;
          driftDirtyRef.current = true;
          if (carved.result.removedAmount > 0.5) {
            spawnBurstParticles(
              hitSnow.stageX,
              hitSnow.stageY,
              Math.min(7, Math.max(2, Math.round(carved.result.removedAmount * 0.28))),
              2.5,
            );
          }
        }
      }
    };

    const releaseDraggedBall = () => {
      const dragging = dragBallRef.current;
      if (!dragging) return;
      dragBallRef.current = null;
      setHoverInteractive(null);

      const idx = snowballsRef.current.findIndex((b) => b.id === dragging.ballId);
      if (idx < 0) return;
      const b = snowballsRef.current[idx];
      const ageMs = performance.now() - dragging.lastMoveAt;
      const speed = Math.hypot(dragging.vxSmooth, dragging.vySmooth);
      const isFlick = ageMs <= 80 && speed > 5.5;
      const vx = isFlick ? Math.max(-14, Math.min(14, dragging.vxSmooth * 0.65)) : 0;
      const vy = isFlick ? Math.max(-12, Math.min(10, dragging.vySmooth * 0.65)) : 0.2;
      snowballsRef.current[idx] = {
        ...b,
        grabbed: false,
        resting: false,
        vx,
        vy,
      };
      driftDirtyRef.current = true;
    };

    const onPointerLeave = () => {
      pointerRef.current.inside = false;
      releaseDraggedBall();
      setHoverInteractive(null);
    };

    const onDoubleClick = (e: MouseEvent) => {
      const metrics = getComposerMetrics();
      if (!metrics) return;
      const { sRect, cRect } = metrics;
      const compX = e.clientX - cRect.left;
      const compY = e.clientY - cRect.top;

      // Double-click a snowball -> pop/smash it into a snow cloud!
      const hitBall = findSnowballAt(compX, compY);
      if (hitBall) {
        snowballsRef.current = snowballsRef.current.filter((b) => b.id !== hitBall.id);
        driftDirtyRef.current = true;
        shakePowerRef.current = Math.max(shakePowerRef.current, 4.5);
        spawnBurstParticles(
          cRect.left - sRect.left + hitBall.x,
          cRect.top - sRect.top + hitBall.y,
          Math.max(16, Math.round(hitBall.radius * 1.1)),
          4.2,
        );
        return;
      }

      const hitSnow = getSnowSurfaceHit(e.clientX, e.clientY);
      if (hitSnow) {
        triggerSmash();
      }
    };

    const onTouchMovePreventScroll = (e: TouchEvent) => {
      if (dragBallRef.current && e.cancelable) {
        e.preventDefault();
      }
    };

    stageEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('touchmove', onTouchMovePreventScroll, { passive: false });
    window.addEventListener('pointerup', releaseDraggedBall);
    window.addEventListener('pointercancel', releaseDraggedBall);
    stageEl.addEventListener('pointerleave', onPointerLeave);
    stageEl.addEventListener('dblclick', onDoubleClick);
    return () => {
      stageEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchmove', onTouchMovePreventScroll);
      window.removeEventListener('pointerup', releaseDraggedBall);
      window.removeEventListener('pointercancel', releaseDraggedBall);
      stageEl.removeEventListener('pointerleave', onPointerLeave);
      stageEl.removeEventListener('dblclick', onDoubleClick);
    };
  }, [composerRef, enabled, spawnBurstParticles, stageRef, triggerSmash]);

  // Main smooth animation loop for Stage Snowfall + Powdery Snowdrift & Rolling Snowballs
  useEffect(() => {
    if (!enabled) {
      flakesRef.current = [];
      particlesRef.current = [];
      snowballsRef.current = [];
      dragBallRef.current = null;
      heightsRef.current = createSnowPileHeightmap(SNOW_PILE_BINS);
      displayHeightsRef.current = heightsRef.current.slice();
      lastRenderedHeightsRef.current = [];
      cachedDriftPatternRef.current = null;
      driftDirtyRef.current = true;
      if (composerRef.current) {
        composerRef.current.style.transform = '';
      }
      const sCanvas = stageCanvasRef.current;
      if (sCanvas) {
        const sctx = sCanvas.getContext('2d');
        sctx?.clearRect(0, 0, sCanvas.width, sCanvas.height);
      }
      const dCanvas = driftCanvasRef.current;
      if (dCanvas) {
        const dctx = dCanvas.getContext('2d');
        dctx?.clearRect(0, 0, dCanvas.width, dCanvas.height);
      }
      return;
    }

    const stageCanvas = stageCanvasRef.current;
    const stageEl = stageRef.current;
    if (!stageCanvas || !stageEl) return;

    let stageW = stageEl.clientWidth;
    let stageH = stageEl.clientHeight;
    const resolveDpr = (width: number) =>
      width < 768 ? Math.min(window.devicePixelRatio || 1, 1.5) : Math.min(window.devicePixelRatio || 1, 2);
    let dpr = resolveDpr(stageW);

    const syncStageSize = () => {
      const nextW = stageEl.clientWidth;
      const nextH = stageEl.clientHeight;
      if (nextW <= 0 || nextH <= 0) return;
      const nextDpr = resolveDpr(nextW);
      if (
        nextW === stageW &&
        nextH === stageH &&
        nextDpr === dpr &&
        stageCanvas.width === Math.max(1, Math.floor(nextW * nextDpr)) &&
        stageCanvas.height === Math.max(1, Math.floor(nextH * nextDpr))
      ) {
        return;
      }
      const prevW = Math.max(1, stageW);
      const prevH = Math.max(1, stageH);
      stageW = nextW;
      stageH = nextH;
      dpr = nextDpr;
      stageCanvas.width = Math.max(1, Math.floor(stageW * dpr));
      stageCanvas.height = Math.max(1, Math.floor(stageH * dpr));
      // Keep flakes proportionally inside viewport when mobile address bar / keyboard resizes stage
      for (const f of flakesRef.current) {
        if (f.x > stageW + 16) f.x = (f.x / prevW) * stageW;
        if (f.y > stageH + 14) f.y = (f.y / prevH) * stageH;
        if (f.x < -16) f.x = Math.random() * stageW;
        if (f.y < -14) f.y = Math.random() * stageH;
      }
      driftDirtyRef.current = true;
    };

    stageCanvas.width = Math.max(1, Math.floor(stageW * dpr));
    stageCanvas.height = Math.max(1, Math.floor(stageH * dpr));

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncStageSize()) : null;
    resizeObserver?.observe(stageEl);
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    vv?.addEventListener('resize', syncStageSize);
    window.addEventListener('resize', syncStageSize);

    if (!stippleTileRef.current || stippleTileRef.current.dark !== isDark) {
      const tile = createPowderyStipplePattern(isDark);
      if (tile) {
        stippleTileRef.current = { dark: isDark, tile };
        cachedDriftPatternRef.current = null;
      }
    }

    const flakeColor = isDark ? '220, 236, 255' : '138, 178, 224';
    if (!nearFlakeSpriteRef.current || nearFlakeSpriteRef.current.dark !== isDark) {
      const sprite = createNearFlakeSprite(flakeColor);
      if (sprite) {
        nearFlakeSpriteRef.current = { dark: isDark, sprite };
      }
    }

    if (flakesRef.current.length === 0) {
      const isMobileInit = stageW < 768;
      const targetCount = reduceMotion ? (isMobileInit ? 12 : 36) : isMobileInit ? 24 : 108;
      for (let i = 0; i < targetCount; i++) {
        flakesRef.current.push(createFlake(stageW, stageH, true));
      }
    }

    let rafId = 0;
    let lastTick = performance.now();
    let lastMobileDriftDraw = 0;
    driftDirtyRef.current = true;

    const drawDriftCanvas = () => {
      const driftCanvas = driftCanvasRef.current;
      const composerEl = composerRef.current;
      if (!driftCanvas || !composerEl) return;

      const compW = composerEl.offsetWidth;
      const cw = compW + DRIFT_CANVAS_SIDE_PAD * 2;
      const ch = DRIFT_CANVAS_HEIGHT;
      const heights = displayHeightsRef.current;
      const n = heights.length;

      const isMobileDrift = stageW < 768;
      const heightDiffThreshold = isMobileDrift ? 0.16 : 0.05;
      let heightChanged = lastRenderedHeightsRef.current.length !== n;
      if (!heightChanged) {
        for (let i = 0; i < n; i++) {
          if (Math.abs(heights[i] - lastRenderedHeightsRef.current[i]) > heightDiffThreshold) {
            heightChanged = true;
            break;
          }
        }
      }

      const hasMovingBalls = snowballsRef.current.some((b) => !b.resting || b.grabbed);
      const widthChanged = Math.abs(cw - lastDriftWidthRef.current) >= 0.5;
      const nowPerf = performance.now();
      if (
        !driftDirtyRef.current &&
        !hasMovingBalls &&
        !widthChanged &&
        (!heightChanged || (isMobileDrift && nowPerf - lastMobileDriftDraw < 66))
      ) {
        return;
      }
      lastMobileDriftDraw = nowPerf;
      lastDriftWidthRef.current = cw;
      driftDirtyRef.current = false;
      lastRenderedHeightsRef.current = heights.slice();

      const targetW = Math.max(1, Math.floor(cw * dpr));
      const targetH = Math.max(1, Math.floor(ch * dpr));
      if (driftCanvas.width !== targetW || driftCanvas.height !== targetH) {
        driftCanvas.width = targetW;
        driftCanvas.height = targetH;
      }

      const dctx = driftCanvas.getContext('2d');
      if (!dctx) return;
      dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dctx.clearRect(0, 0, cw, ch);

      const baseLineY = DRIFT_CANVAS_TOP_PAD;
      const leftEdge = DRIFT_CANVAS_SIDE_PAD;
      let maxH = 0;
      for (let i = 0; i < n; i++) {
        if (heights[i] > maxH) maxH = heights[i];
      }

      const tileCanvas = stippleTileRef.current?.tile ?? null;
      let pattern: CanvasPattern | null = null;
      if (tileCanvas) {
        if (
          cachedDriftPatternRef.current &&
          cachedDriftPatternRef.current.ctx === dctx &&
          cachedDriftPatternRef.current.dark === isDark
        ) {
          pattern = cachedDriftPatternRef.current.pattern;
        } else {
          pattern = dctx.createPattern(tileCanvas, 'repeat');
          cachedDriftPatternRef.current = { ctx: dctx, dark: isDark, pattern };
        }
      }

      if (maxH > 0.35) {
        const xStart = leftEdge + 2;
        const xEnd = leftEdge + compW - 2;
        const innerLeft = xStart + 12;
        const innerSpan = Math.max(1, compW - 28);

        const buildSnowPath = (offsetY: number = 0) => {
          dctx.beginPath();
          const firstH = heights[0];
          const lastH = heights[n - 1];

          // Smooth rounded left corner hugging the 26px border-radius cleanly (zero side wings)
          dctx.moveTo(xStart + 1, baseLineY + offsetY + Math.min(10, firstH * 0.24 + 4.2));
          dctx.quadraticCurveTo(
            xStart - 0.5,
            baseLineY + offsetY - Math.max(2.5, firstH * 0.45),
            innerLeft,
            baseLineY + offsetY - firstH,
          );

          // Ultra-smooth midpoint spline along the top ridge
          for (let i = 0; i < n - 1; i++) {
            const x0 = innerLeft + (i / (n - 1)) * innerSpan;
            const x1 = innerLeft + ((i + 1) / (n - 1)) * innerSpan;
            const y0 = baseLineY + offsetY - heights[i];
            const y1 = baseLineY + offsetY - heights[i + 1];
            dctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
          }

          dctx.lineTo(xEnd - 12, baseLineY + offsetY - lastH);
          // Smooth rounded right corner
          dctx.quadraticCurveTo(
            xEnd + 0.5,
            baseLineY + offsetY - Math.max(2.5, lastH * 0.45),
            xEnd - 1,
            baseLineY + offsetY + Math.min(10, lastH * 0.24 + 4.2),
          );

          // Silky smooth undulating bottom drape hugging the top border of the composer
          const bottomSteps = 32;
          const bPts: Array<{ x: number; y: number }> = [];
          for (let s = bottomSteps; s >= 0; s--) {
            const st = s / bottomSteps;
            const sx = xStart + 1 + st * (xEnd - xStart - 2);
            const hHere = sampleSnowHeightAt(heights, st);
            const leftCorner = Math.exp(-Math.pow(st / 0.03, 2)) * 5.2;
            const rightCorner = Math.exp(-Math.pow((1 - st) / 0.03, 2)) * 5.2;
            const softDrape =
              hHere > 2
                ? 2.0 + Math.min(3.0, hHere * 0.065) + Math.sin(st * Math.PI * 2.3 + 0.35) * 1.0
                : Math.min(1.8, hHere * 0.45);
            bPts.push({ x: sx, y: baseLineY + offsetY + softDrape + leftCorner + rightCorner });
          }

          for (let i = 0; i < bPts.length - 1; i++) {
            const mx = (bPts[i].x + bPts[i + 1].x) * 0.5;
            const my = (bPts[i].y + bPts[i + 1].y) * 0.5;
            dctx.quadraticCurveTo(bPts[i].x, bPts[i].y, mx, my);
          }
          dctx.lineTo(bPts[bPts.length - 1].x, bPts[bPts.length - 1].y);
          dctx.closePath();
        };

        // 1. Feathered soft ambient aura + silky luminous snow body fill (zero crisp outer stroke!)
        dctx.save();
        buildSnowPath(0);
        const topY = baseLineY - Math.max(24, maxH + 4);
        const grad = dctx.createLinearGradient(0, topY, 0, baseLineY + 10);
        if (isDark) {
          grad.addColorStop(0, '#F8FBFF');
          grad.addColorStop(0.45, '#E0EEFB');
          grad.addColorStop(1, '#A9C5E6');
        } else {
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.42, '#F4F8FE');
          grad.addColorStop(1, '#DFECF9');
        }
        dctx.shadowColor = isDark ? 'rgba(135, 182, 232, 0.22)' : 'rgba(150, 188, 228, 0.26)';
        dctx.shadowBlur = 7;
        dctx.shadowOffsetY = 1.5;
        dctx.fillStyle = grad;
        dctx.fill();
        dctx.restore();

        // 2. Seamless radial watercolor dune-fold shading + micro-stipple texture + crest glow clipped inside silhouette
        dctx.save();
        buildSnowPath(0);
        dctx.clip();

        // Helper painting a seamless feathered elliptical snow hollow (zero polygon seams!)
        const paintSoftDuneHollow = (
          cx: number,
          cy: number,
          rx: number,
          ry: number,
          angleRad: number,
          innerAlpha: number,
        ) => {
          dctx.save();
          dctx.translate(cx, cy);
          dctx.rotate(angleRad);
          dctx.scale(1, ry / Math.max(1, rx));
          const rGrad = dctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
          const rgb = isDark ? '112, 156, 206' : '176, 205, 238';
          rGrad.addColorStop(0, `rgba(${rgb}, ${innerAlpha.toFixed(3)})`);
          rGrad.addColorStop(0.55, `rgba(${rgb}, ${(innerAlpha * 0.45).toFixed(3)})`);
          rGrad.addColorStop(1, `rgba(${rgb}, 0)`);
          dctx.fillStyle = rGrad;
          dctx.beginPath();
          dctx.arc(0, 0, rx, 0, Math.PI * 2);
          dctx.fill();
          dctx.restore();
        };

        // Diagonal sweeping hollow shadows beneath crests (completely seamless fade in all directions)
        paintSoftDuneHollow(
          leftEdge + compW * 0.24,
          baseLineY + 2,
          compW * 0.22,
          Math.max(14, maxH * 0.46),
          0.18,
          isDark ? 0.36 : 0.44,
        );
        paintSoftDuneHollow(
          leftEdge + compW * 0.56,
          baseLineY + 4,
          compW * 0.2,
          Math.max(12, maxH * 0.42),
          -0.14,
          isDark ? 0.3 : 0.38,
        );
        paintSoftDuneHollow(
          leftEdge + compW * 0.84,
          baseLineY + 2,
          compW * 0.2,
          Math.max(16, maxH * 0.54),
          0.22,
          isDark ? 0.38 : 0.46,
        );

        // Extra-fine velvety powdery stipple texture overlaid cleanly inside silhouette
        if (pattern) {
          dctx.fillStyle = pattern;
          dctx.fillRect(leftEdge - 6, baseLineY - SNOW_MAX_HEIGHT_PX - 18, compW + 12, SNOW_MAX_HEIGHT_PX + 36);
        }

        // Luminous top-crest feather highlight (strictly inside clip -> zero outer edge line!)
        dctx.beginPath();
        for (let i = 0; i < n - 1; i++) {
          const x0 = innerLeft + (i / (n - 1)) * innerSpan;
          const x1 = innerLeft + ((i + 1) / (n - 1)) * innerSpan;
          const y0 = baseLineY - heights[i];
          const y1 = baseLineY - heights[i + 1];
          if (i === 0) dctx.moveTo(x0, y0);
          dctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
        }
        dctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.5)' : 'rgba(255, 255, 255, 0.88)';
        dctx.lineWidth = 2.6;
        dctx.stroke();

        dctx.restore();
      }

      // Render round powdery interactive snowballs ("gol gol barf k gole") on top!
      for (const ball of snowballsRef.current) {
        drawTexturedSnowball(
          dctx,
          leftEdge + ball.x,
          baseLineY + ball.y,
          ball.radius,
          ball.rot,
          isDark,
          pattern,
        );
      }
    };

    const renderFrame = (now: number) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        lastTick = now;
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }

      const rawMs = Math.max(4, now - lastTick);
      const dt = Math.min(1.85, Math.max(0.45, rawMs / 16.67));
      const dtSeconds = Math.min(0.05, rawMs / 1000);
      lastTick = now;

      syncStageSize();

      const ctx = stageCanvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, stageW, stageH);

      const isBlizzard = now < blizzardUntilRef.current;
      const composerEl = composerRef.current;
      const sRect = stageEl.getBoundingClientRect();
      const cRect = composerEl ? composerEl.getBoundingClientRect() : null;
      const compBox = cRect
        ? {
            left: cRect.left - sRect.left,
            right: cRect.right - sRect.left,
            top: cRect.top - sRect.top,
            width: Math.max(1, cRect.width),
          }
        : null;

      // Time-based lush snowbank expansion + silky heightmap interpolation
      if (!reduceMotion) {
        heightsRef.current = expandSnowOverTime(
          heightsRef.current,
          dtSeconds,
          isBlizzard ? 3.8 : 0.72,
        );
        displayHeightsRef.current = lerpHeightmap(
          displayHeightsRef.current,
          heightsRef.current,
          Math.min(0.28, 0.14 * dt),
        );
      }

      // Smooth composer wobble when smashed/carved
      if (composerEl) {
        if (shakePowerRef.current > 0.2) {
          const sx = (Math.random() - 0.5) * shakePowerRef.current * 0.65;
          const sy = (Math.random() - 0.5) * shakePowerRef.current * 0.4;
          const sr = (Math.random() - 0.5) * shakePowerRef.current * 0.1;
          composerEl.style.transform = `translate3d(${sx.toFixed(2)}px, ${sy.toFixed(2)}px, 0) rotate(${sr.toFixed(2)}deg)`;
          shakePowerRef.current *= 0.84;
        } else if (composerEl.style.transform) {
          composerEl.style.transform = '';
          shakePowerRef.current = 0;
        }
      }

      // Advance snowball rolling / gravity / snowman stacking physics synced against displayed drift height
      if (compBox && snowballsRef.current.length > 0) {
        const stepped = stepSnowballs(snowballsRef.current, displayHeightsRef.current, compBox.width, dt);
        snowballsRef.current = stepped.balls;
        if (stepped.splats.length > 0) {
          driftDirtyRef.current = true;
          for (const sp of stepped.splats) {
            const normX = sp.x / compBox.width;
            heightsRef.current = accumulateSnowAt(heightsRef.current, normX, sp.radius * 0.22, 5);
            spawnBurstParticles(
              compBox.left + sp.x,
              compBox.top + sp.y,
              Math.max(12, Math.round(sp.radius)),
              3.8,
            );
          }
        }
      }

      const isMobile = stageW < 768;
      const targetFlakeCount = reduceMotion
        ? isMobile
          ? 12
          : 36
        : isBlizzard
          ? isMobile
            ? 48
            : 185
          : isMobile
            ? 24
            : 108;
      if (flakesRef.current.length < targetFlakeCount && Math.random() < (isBlizzard ? 0.85 : 0.35)) {
        flakesRef.current.push(createFlake(stageW, stageH, false));
      } else if (flakesRef.current.length > targetFlakeCount + (isMobile ? 4 : 12)) {
        flakesRef.current.splice(0, isMobile ? 3 : 2);
      }

      const pointer = pointerRef.current;
      const windDrift = isBlizzard ? 1.1 : 0.08 * Math.sin(now * 0.00042);
      const nearSprite = nearFlakeSpriteRef.current?.sprite ?? null;

      if (!reduceMotion) {
        for (let i = 0; i < flakesRef.current.length; i++) {
          const f = flakesRef.current[i];
          f.swayPhase += f.swayFreq * dt;
          f.rot += f.spin * dt;

          if (pointer.inside) {
            const nextV = applyPointerBreeze(f, pointer.x, pointer.y, pointer.vx, pointer.vy, 92);
            f.vx = nextV.vx;
            f.vy = nextV.vy;
          }

          const baseFall = f.layer === 'far' ? 0.55 : f.layer === 'mid' ? 0.92 : 1.25;
          const harmonicSway = Math.sin(f.swayPhase) * 0.78 + Math.cos(f.swayPhase * 0.53) * 0.22;
          f.vx = f.vx * 0.96 + (harmonicSway * f.swayAmp + windDrift) * 0.04;
          f.vy = Math.max(0.32, Math.min(4.6, f.vy * 0.982 + (isBlizzard ? 0.08 : baseFall * 0.02)));
          f.x += f.vx * dt;
          f.y += f.vy * dt;

          if (f.x < -16) f.x = stageW + 12;
          if (f.x > stageW + 16) f.x = -12;

          let landed = false;
          if (compBox && f.x >= compBox.left + 8 && f.x <= compBox.right - 8) {
            const normX = (f.x - compBox.left) / compBox.width;
            const localH = sampleSnowHeightAt(displayHeightsRef.current, normX);
            const pileTopY = compBox.top - localH * 0.85;
            if (f.y >= pileTopY && f.y <= compBox.top + 8) {
              heightsRef.current = accumulateSnowAt(
                heightsRef.current,
                normX,
                isBlizzard ? 0.65 : 0.18,
                5,
              );
              driftDirtyRef.current = true;
              landed = true;
            }
          }

          if (landed || f.y > stageH + 14) {
            flakesRef.current[i] = createFlake(stageW, stageH, false);
          }

          drawLayeredSnowflake(ctx, f, flakeColor, nearSprite);
        }
      } else {
        for (const f of flakesRef.current) {
          drawLayeredSnowflake(ctx, f, flakeColor, nearSprite);
        }
      }

      // Draw powdery burst particles
      const parts = particlesRef.current;
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          parts.splice(i, 1);
          continue;
        }
        p.vy += 0.15 * dt;
        p.vx *= 0.984;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        const fade = 1 - p.life / p.maxLife;
        const alpha = p.alpha * fade;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (p.tint === 'sparkle') {
          ctx.fillStyle = isDark
            ? `rgba(255, 255, 255, ${alpha.toFixed(3)})`
            : `rgba(155, 198, 240, ${alpha.toFixed(3)})`;
          ctx.fillRect(-p.radius, -p.radius * 0.32, p.radius * 2, p.radius * 0.64);
          ctx.fillRect(-p.radius * 0.32, -p.radius, p.radius * 0.64, p.radius * 2);
        } else {
          ctx.fillStyle = isDark
            ? `rgba(235, 244, 255, ${alpha.toFixed(3)})`
            : p.tint === 'ice'
              ? `rgba(255, 255, 255, ${alpha.toFixed(3)})`
              : `rgba(195, 222, 248, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(0, 0, p.radius * (0.65 + fade * 0.35), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      pointerRef.current.vx *= 0.65;
      pointerRef.current.vy *= 0.65;

      drawDriftCanvas();

      if (!reduceMotion || parts.length > 0 || shakePowerRef.current > 0.2 || dragBallRef.current) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      vv?.removeEventListener('resize', syncStageSize);
      window.removeEventListener('resize', syncStageSize);
      if (composerRef.current) {
        composerRef.current.style.transform = '';
      }
    };
  }, [composerRef, enabled, isDark, reduceMotion, spawnBurstParticles, stageRef]);

  if (!enabled) return null;

  return (
    <>
      <canvas
        ref={stageCanvasRef}
        aria-hidden="true"
        data-testid="winter-snow-stage-canvas"
        className="pointer-events-none absolute inset-0 z-[25] block h-full w-full"
        style={{ cursor: hoverInteractive ?? undefined }}
      />
      <DriftCanvasPortalTarget
        driftCanvasRef={driftCanvasRef}
        composerRef={composerRef}
        enabled={enabled}
        cursorMode={hoverInteractive}
      />
    </>
  );
};

interface DriftCanvasPortalTargetProps {
  driftCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  composerRef: React.RefObject<HTMLDivElement | null>;
  enabled: boolean;
  cursorMode: 'grab' | 'grabbing' | null;
}

const DriftCanvasPortalTarget: React.FC<DriftCanvasPortalTargetProps> = ({
  driftCanvasRef,
  composerRef,
  enabled,
  cursorMode,
}) => {
  const [mountEl, setMountEl] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    setMountEl(composerRef.current);
  }, [composerRef, enabled]);

  if (!enabled || !mountEl) return null;

  return createPortal(
    <canvas
      ref={driftCanvasRef}
      aria-hidden="true"
      data-testid="winter-composer-snowdrift"
      className="pointer-events-none absolute z-20 block"
      style={{
        top: `-${DRIFT_CANVAS_TOP_PAD}px`,
        left: `-${DRIFT_CANVAS_SIDE_PAD}px`,
        right: `-${DRIFT_CANVAS_SIDE_PAD}px`,
        height: `${DRIFT_CANVAS_HEIGHT}px`,
        cursor: cursorMode ?? undefined,
      }}
    />,
    mountEl,
  );
};
