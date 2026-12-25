export const SNOW_PILE_BINS = 128;
export const SNOW_MAX_HEIGHT_PX = 68;
export const SNOW_MIN_FROST_PX = 1.6;
export const SNOWBALL_MIN_RADIUS = 9;
export const SNOWBALL_MAX_RADIUS = 33;

export interface SnowCarveResult {
  removedAmount: number;
  centerBin: number;
  peakXNorm: number;
}

export interface SnowBlastParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  life: number;
  maxLife: number;
  spin: number;
  rot: number;
  tint: 'ice' | 'frost' | 'sparkle';
}

export interface AmbientSnowflake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  swayPhase: number;
  swayAmp: number;
  swayFreq: number;
  rot: number;
  spin: number;
  layer: 'far' | 'mid' | 'near';
}

export interface Snowball {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  rot: number;
  seed: number;
  resting: boolean;
  grabbed: boolean;
}

export interface SlashSkill {
  id: string;
  command: string;
  label: string;
  description: string;
  category: 'workflow' | 'tool' | 'seasonal';
  badge?: string;
  promptTemplate?: string;
  action: 'insert' | 'toggle-web' | 'toggle-code' | 'blizzard' | 'melt';
}

export const SLASH_SKILLS: SlashSkill[] = [
  {
    id: 'research',
    command: 'research',
    label: 'Deep Research',
    description: 'Enable live web search and gather verified insights',
    category: 'tool',
    badge: 'Web',
    promptTemplate: 'Research thoroughly with live sources and key citations: ',
    action: 'toggle-web',
  },
  {
    id: 'code',
    command: 'code',
    label: 'Code Architect',
    description: 'Design, debug, or write clean production TypeScript/UI code',
    category: 'tool',
    badge: 'Dev',
    promptTemplate: 'Design and implement clean production code for: ',
    action: 'toggle-code',
  },
  {
    id: 'plan',
    command: 'plan',
    label: 'Plan & Tasks',
    description: 'Break a goal into clear steps, schedule blocks, and tasks',
    category: 'workflow',
    promptTemplate: 'Break this down into prioritized steps, timeline, and actionable tasks: ',
    action: 'insert',
  },
  {
    id: 'summarize',
    command: 'summarize',
    label: 'Crisp Summary',
    description: 'Distill notes, files, or threads into executive takeaways',
    category: 'workflow',
    promptTemplate: 'Summarize the key points, decisions, and next actions concisely: ',
    action: 'insert',
  },
  {
    id: 'brainstorm',
    command: 'brainstorm',
    label: 'Brainstorm Angles',
    description: 'Generate creative directions, hooks, and fresh concepts',
    category: 'workflow',
    promptTemplate: 'Give me 5 original, practical angles and ideas for: ',
    action: 'insert',
  },
  {
    id: 'blizzard',
    command: 'blizzard',
    label: 'Summon Blizzard',
    description: 'Send a festive snowstorm and pile fresh snow onto the input',
    category: 'seasonal',
    badge: 'Winter',
    action: 'blizzard',
  },
  {
    id: 'melt',
    command: 'melt',
    label: 'Shake & Smash Snow',
    description: 'Blast the snowdrift off your chat input in one avalanche',
    category: 'seasonal',
    badge: 'Winter',
    action: 'melt',
  },
];

/**
 * Computes the organic multi-dune envelope weight [0.4..1.45] across normalized X [0..1]
 * so snow grows naturally into Claude-style asymmetric rolling drifts (higher right shoulder, gentle center saddle).
 */
export function getDriftEnvelopeAt(normX: number): number {
  const t = Math.max(0, Math.min(1, normX));
  const edgeL = Math.min(1, t / 0.085);
  const edgeR = Math.min(1, (1 - t) / 0.085);
  const cornerTaper = Math.pow(Math.sin((Math.min(edgeL, edgeR) * Math.PI) / 2), 1.25);

  const leftMound = Math.exp(-Math.pow((t - 0.17) / 0.16, 2)) * 0.42;
  const centerMound = Math.exp(-Math.pow((t - 0.48) / 0.2, 2)) * 0.34;
  const rightPeak = Math.exp(-Math.pow((t - 0.81) / 0.17, 2)) * 0.72;
  return (0.48 + leftMound + centerMound + rightPeak) * cornerTaper;
}

/**
 * Generates an initial silky starter snowdrift profile across the top of the composer
 * that naturally expands taller and plumper over time as snowflakes accumulate.
 */
export function createSnowPileHeightmap(bins: number = SNOW_PILE_BINS): number[] {
  const safeBins = Math.max(16, Math.round(bins));
  const heights: number[] = new Array(safeBins).fill(0);
  for (let i = 0; i < safeBins; i++) {
    const t = i / (safeBins - 1);
    const envelope = getDriftEnvelopeAt(t);
    const raw = 21.5 * envelope;
    heights[i] = Math.max(SNOW_MIN_FROST_PX, Math.min(SNOW_MAX_HEIGHT_PX, Number(raw.toFixed(2))));
  }
  return smoothSnowHeightmap(heights, 4);
}

/**
 * Smooths heightmap with gentle [0.22, 0.56, 0.22] Gaussian passes so drifts are always velvety & curved.
 */
export function smoothSnowHeightmap(heights: number[], passes: number = 2): number[] {
  const n = heights.length;
  if (n < 3) return heights.slice();
  let cur = heights.slice();
  for (let p = 0; p < passes; p++) {
    const next = cur.slice();
    for (let i = 1; i < n - 1; i++) {
      next[i] = cur[i - 1] * 0.22 + cur[i] * 0.56 + cur[i + 1] * 0.22;
    }
    // Keep soft tapered shoulders at the ends
    next[0] = Math.min(cur[0], cur[1] * 0.78);
    next[n - 1] = Math.min(cur[n - 1], cur[n - 2] * 0.78);
    cur = next;
  }
  return cur;
}

/**
 * Gently relaxes steep snow cliffs so carved or accumulated mounds retain smooth, powdery contours.
 */
export function relaxSnowSlope(heights: number[], maxDiff: number = 1.65, passes: number = 2): number[] {
  const next = heights.slice();
  const n = next.length;
  if (n < 3) return next;
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n - 1; i++) {
      const diff = next[i] - next[i + 1];
      if (Math.abs(diff) > maxDiff) {
        const shift = (Math.abs(diff) - maxDiff) * 0.38;
        if (diff > 0) {
          next[i] -= shift;
          next[i + 1] += shift;
        } else {
          next[i] += shift;
          next[i + 1] -= shift;
        }
      }
    }
  }
  return smoothSnowHeightmap(next, 1);
}

/**
 * Expands the snowdrift smoothly over elapsed time (`dtSeconds`), building tall pillowy
 * asymmetric mounds (like Claude's deep winter snowbank) up to `SNOW_MAX_HEIGHT_PX`.
 */
export function expandSnowOverTime(
  heights: number[],
  dtSeconds: number,
  ratePxPerSec: number = 0.85,
): number[] {
  const n = heights.length;
  if (n === 0 || dtSeconds <= 0 || ratePxPerSec <= 0) return heights.slice();
  const next = heights.slice();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const envelope = getDriftEnvelopeAt(t);
    const localCap = Math.min(SNOW_MAX_HEIGHT_PX, 54 * envelope + 4);
    if (next[i] < localCap) {
      // Diminishing ease-out growth as height approaches its lush natural cap
      const headroom = (localCap - next[i]) / Math.max(1, localCap);
      const delta = ratePxPerSec * dtSeconds * envelope * (0.35 + 0.65 * headroom);
      next[i] = Math.min(localCap, next[i] + delta);
    }
  }
  return smoothSnowHeightmap(next, 1);
}

/**
 * Smoothly interpolates displayed heightmap toward target heightmap so all growth & carving glides like silk.
 */
export function lerpHeightmap(current: number[], target: number[], factor: number = 0.16): number[] {
  if (current.length !== target.length) return target.slice();
  const alpha = Math.max(0.01, Math.min(1, factor));
  const next = new Array<number>(target.length);
  for (let i = 0; i < target.length; i++) {
    next[i] = current[i] + (target[i] - current[i]) * alpha;
  }
  return next;
}

/**
 * Samples interpolated snow height (px) at normalized X [0..1].
 */
export function sampleSnowHeightAt(heights: number[], normX: number): number {
  const n = heights.length;
  if (n === 0) return 0;
  const clamped = Math.max(0, Math.min(1, normX));
  const fIdx = clamped * (n - 1);
  const lo = Math.floor(fIdx);
  const hi = Math.min(n - 1, lo + 1);
  const frac = fIdx - lo;
  return heights[lo] * (1 - frac) + heights[hi] * frac;
}

/**
 * Adds newly landed snow at normalized horizontal coordinate [0..1] onto the heightmap.
 */
export function accumulateSnowAt(
  heights: number[],
  normX: number,
  amount: number = 1.6,
  spreadBins: number = 6,
): number[] {
  const n = heights.length;
  if (n === 0 || amount <= 0) return heights.slice();
  const clampedX = Math.max(0, Math.min(1, normX));
  const center = clampedX * (n - 1);
  const next = heights.slice();
  const lo = Math.max(0, Math.floor(center - spreadBins * 2));
  const hi = Math.min(n - 1, Math.ceil(center + spreadBins * 2));

  for (let i = lo; i <= hi; i++) {
    const dist = (i - center) / Math.max(1, spreadBins);
    const weight = Math.exp(-0.5 * dist * dist);
    const t = i / (n - 1);
    const envelope = getDriftEnvelopeAt(t);
    const localCap = Math.min(SNOW_MAX_HEIGHT_PX, Math.max(14, 56 * envelope + 4));
    next[i] = Math.min(localCap, next[i] + amount * weight);
  }
  return relaxSnowSlope(next, 1.85, 1);
}

/**
 * Carves/scoops snow away around normX, leaving a subtle thin icy film floor when desired.
 */
export function carveSnowAt(
  heights: number[],
  normX: number,
  radiusNorm: number = 0.068,
  power: number = 11,
  floorHeight: number = SNOW_MIN_FROST_PX,
): { heights: number[]; result: SnowCarveResult } {
  const n = heights.length;
  if (n === 0) {
    return { heights: [], result: { removedAmount: 0, centerBin: 0, peakXNorm: 0.5 } };
  }
  const clampedX = Math.max(0, Math.min(1, normX));
  const center = clampedX * (n - 1);
  const radiusBins = Math.max(2, radiusNorm * (n - 1));
  const next = heights.slice();
  let removedAmount = 0;

  const lo = Math.max(0, Math.floor(center - radiusBins * 1.4));
  const hi = Math.min(n - 1, Math.ceil(center + radiusBins * 1.4));

  for (let i = lo; i <= hi; i++) {
    const dist = Math.abs(i - center) / radiusBins;
    if (dist <= 1) {
      const falloff = Math.cos((dist * Math.PI) / 2);
      const carve = power * falloff * falloff;
      const minFloor = Math.min(next[i], floorHeight);
      const actual = Math.max(0, Math.min(next[i] - minFloor, carve));
      next[i] = Math.max(minFloor, next[i] - actual);
      removedAmount += actual;
    } else if (dist <= 1.4 && next[i] > floorHeight + 0.5) {
      const pushWeight = 1 - (dist - 1) / 0.4;
      next[i] = Math.min(SNOW_MAX_HEIGHT_PX, next[i] + Math.min(1.0, power * 0.045) * pushWeight);
    }
  }

  return {
    heights: relaxSnowSlope(next, 2.0, 1),
    result: {
      removedAmount: Number(removedAmount.toFixed(2)),
      centerBin: Math.round(center),
      peakXNorm: clampedX,
    },
  };
}

/**
 * Computes total remaining snow coverage ratio [0..1] relative to the default starter drift mass.
 */
export function computeSnowCoverageRatio(heights: number[]): number {
  if (heights.length === 0) return 0;
  const total = heights.reduce((sum, h) => sum + Math.max(0, h), 0);
  const baselinePerBin = 20;
  return Math.max(0, Math.min(1, total / (heights.length * baselinePerBin)));
}

/**
 * Clears the entire pile in a dramatic avalanche smash, returning the total volume displaced.
 */
export function smashSnowPile(heights: number[]): { heights: number[]; displacedMass: number } {
  const displacedMass = heights.reduce((sum, h) => sum + Math.max(0, h), 0);
  return {
    heights: new Array(heights.length).fill(0),
    displacedMass: Number(displacedMass.toFixed(2)),
  };
}

/**
 * Spawns a round textured snowball ("barf ka gola") scooped at normalized X along the composer.
 */
export function createSnowball(
  x: number,
  y: number,
  radius: number = 13,
  seed: number = Math.random() * 1000,
): Snowball {
  return {
    id: `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: Math.max(SNOWBALL_MIN_RADIUS, Math.min(SNOWBALL_MAX_RADIUS, radius)),
    rot: 0,
    seed,
    resting: false,
    grabbed: false,
  };
}

/**
 * Rolls an existing snowball along the snowdrift heightmap, rotating smoothly,
 * carving snow under its path, and growing bigger ("gol gol barf ka gola") as it absorbs snow!
 */
export function rollSnowballOnDrift(
  ball: Snowball,
  nextX: number,
  heights: number[],
  compWidth: number,
  nextY?: number,
): { ball: Snowball; heights: number[]; absorbedMass: number } {
  const clampedX = Math.max(ball.radius + 4, Math.min(Math.max(40, compWidth - ball.radius - 4), nextX));
  const dx = clampedX - ball.x;
  const dist = Math.abs(dx);
  const normX = clampedX / Math.max(1, compWidth);
  const snowHere = sampleSnowHeightAt(heights, normX);

  const surfaceY = -snowHere * 0.72 - ball.radius * 0.76;
  const effectiveY = typeof nextY === 'number' ? Math.min(surfaceY, nextY) : surfaceY;
  const nearSurface = typeof nextY !== 'number' || nextY >= surfaceY - 14;

  let nextHeights = heights;
  let absorbedMass = 0;
  let nextRadius = ball.radius;

  if (nearSurface && dist > 0.8 && snowHere > SNOW_MIN_FROST_PX + 0.6) {
    const carvePower = Math.min(4.2, dist * 0.24);
    const carveRadiusNorm = Math.max(0.032, (ball.radius * 1.15) / Math.max(200, compWidth));
    const carved = carveSnowAt(heights, normX, carveRadiusNorm, carvePower, SNOW_MIN_FROST_PX);
    nextHeights = carved.heights;
    absorbedMass = carved.result.removedAmount;
    if (absorbedMass > 0.05 && nextRadius < SNOWBALL_MAX_RADIUS) {
      nextRadius = Math.min(SNOWBALL_MAX_RADIUS, nextRadius + Math.min(0.65, absorbedMass * 0.065));
    }
  }

  return {
    ball: {
      ...ball,
      x: clampedX,
      y: effectiveY,
      radius: Number(nextRadius.toFixed(2)),
      rot: ball.rot + dx / Math.max(8, ball.radius),
    },
    heights: nextHeights,
    absorbedMass,
  };
}

/**
 * Advances free (non-grabbed) snowballs with gravity, rolling friction, snowbank resting,
 * and snowman-style stacking onto other resting snowballs!
 */
export function stepSnowballs(
  balls: Snowball[],
  heights: number[],
  compWidth: number,
  dt: number = 1,
): { balls: Snowball[]; splats: Array<{ x: number; y: number; radius: number }> } {
  const splats: Array<{ x: number; y: number; radius: number }> = [];
  const nextBalls: Snowball[] = [];

  for (let i = 0; i < balls.length; i++) {
    const b = { ...balls[i] };
    if (b.grabbed) {
      nextBalls.push(b);
      continue;
    }

    b.vy += 0.32 * dt;
    b.vx *= Math.pow(0.975, dt);
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += (b.vx / Math.max(8, b.radius)) * dt;

    if (b.x < -40 || b.x > compWidth + 40 || b.y > 42) {
      splats.push({ x: Math.max(0, Math.min(compWidth, b.x)), y: Math.min(18, b.y), radius: b.radius });
      continue;
    }

    if (b.x >= 8 && b.x <= compWidth - 8) {
      const normX = b.x / Math.max(1, compWidth);
      const snowH = sampleSnowHeightAt(heights, normX);
      const rimFloorY = -snowH * 0.72 - b.radius * 0.74;

      let stacked = false;
      for (let j = 0; j < nextBalls.length; j++) {
        const other = nextBalls[j];
        const dx = b.x - other.x;
        const dy = b.y - other.y;
        const minDist = b.radius + other.radius * 0.88;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.001 && dist < minDist) {
          if (dy < -other.radius * 0.28 && Math.abs(dx) < minDist * 0.56) {
            const targetY = other.y - Math.sqrt(Math.max(0, minDist * minDist - dx * dx));
            if (b.vy > 7.5) {
              splats.push({ x: b.x, y: b.y, radius: b.radius });
              stacked = true;
              break;
            }
            b.y = targetY;
            b.vy = Math.abs(b.vy) > 1.8 ? -b.vy * 0.22 : 0;
            b.vx *= 0.82;
            b.resting = Math.abs(b.vx) < 0.14 && Math.abs(b.vy) < 0.25;
            stacked = true;
            break;
          } else {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minDist - dist;
            b.x += nx * overlap * 0.65;
            b.y += ny * overlap * 0.65;
            b.vx += nx * 0.85;
          }
        }
      }

      if (splats.some((s) => Math.abs(s.x - b.x) < 1 && Math.abs(s.y - b.y) < 1)) {
        continue;
      }

      if (!stacked && b.y >= rimFloorY) {
        if (b.vy > 9.5) {
          splats.push({ x: b.x, y: rimFloorY, radius: b.radius });
          continue;
        }
        b.y = rimFloorY;
        b.vy = Math.abs(b.vy) > 1.9 ? -b.vy * 0.24 : 0;
        b.vx *= 0.86;
        if (Math.abs(b.vx) < 0.12 && Math.abs(b.vy) < 0.22) {
          b.vx = 0;
          b.vy = 0;
          b.resting = true;
        } else {
          b.resting = false;
        }
      }
    }

    nextBalls.push(b);
  }

  return { balls: nextBalls, splats };
}

/**
 * Applies smooth mouse breeze disturbance onto an ambient snowflake.
 */
export function applyPointerBreeze(
  flake: Pick<AmbientSnowflake, 'x' | 'y' | 'vx' | 'vy'>,
  pointerX: number,
  pointerY: number,
  pointerVx: number,
  pointerVy: number,
  radiusPx: number = 95,
): { vx: number; vy: number } {
  const dx = flake.x - pointerX;
  const dy = flake.y - pointerY;
  const distSq = dx * dx + dy * dy;
  if (distSq > radiusPx * radiusPx || distSq < 0.001) {
    return { vx: flake.vx, vy: flake.vy };
  }
  const dist = Math.sqrt(distSq);
  const strength = 1 - dist / radiusPx;
  const pushX =
    (dx / dist) * strength * 0.42 + Math.max(-3.2, Math.min(3.2, pointerVx * 0.085)) * strength;
  const pushY =
    (dy / dist) * strength * 0.22 + Math.max(-2.2, Math.min(2.2, pointerVy * 0.055)) * strength;
  return {
    vx: Math.max(-5.2, Math.min(5.2, flake.vx + pushX)),
    vy: Math.max(-1.6, Math.min(5.0, flake.vy + pushY)),
  };
}

/**
 * Formats Claude-style seasonal greeting cleanly using the user's preferred name.
 */
export function resolveSnowGreeting(addressMeAs: string): string {
  const cleaned = addressMeAs.trim();
  return cleaned ? `Warm wishes, ${cleaned}` : 'Warm wishes';
}

/**
 * Detects an active leading slash command query (e.g. "/", "/res", "/bliz") in the composer draft.
 */
export function parseSlashTrigger(draft: string): string | null {
  const trimmedStart = draft.trimStart();
  if (!trimmedStart.startsWith('/')) return null;
  if (/\s/.test(trimmedStart)) return null;
  return trimmedStart.slice(1).toLowerCase();
}

/**
 * Filters available slash skills by command name, label, or description.
 */
export function filterSlashSkills(query: string): SlashSkill[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_SKILLS;
  return SLASH_SKILLS.filter(
    (skill) =>
      skill.command.toLowerCase().includes(q) ||
      skill.label.toLowerCase().includes(q) ||
      skill.description.toLowerCase().includes(q),
  );
}
