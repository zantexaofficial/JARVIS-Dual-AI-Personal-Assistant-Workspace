import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { AssistantId } from '../types.ts';
import type { HologramState } from '../utils/hologram.ts';

interface HologramCanvasProps {
  assistant: AssistantId;
  assistantLabel?: string;
  state: HologramState;
  micLevel: number;
  muted?: boolean;
  inputAnalyserRef: React.MutableRefObject<AnalyserNode | null>;
  outputAnalyserRef: React.MutableRefObject<AnalyserNode | null>;
  pulseNonce?: number;
  variant?: 'full' | 'home-stage' | 'home-compact';
  testId?: string;
  onClick?: () => void;
}

function createGlowTexture(innerColor: string, midColor: string, outerColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    gradient.addColorStop(0, innerColor);
    gradient.addColorStop(0.25, midColor);
    gradient.addColorStop(0.55, outerColor);
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export const HologramCanvas: React.FC<HologramCanvasProps> = ({
  assistant,
  state,
  micLevel,
  muted = false,
  inputAnalyserRef,
  outputAnalyserRef,
  pulseNonce = 0,
  variant = 'full',
  testId = 'hologram-canvas',
  onClick,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Keep latest props in refs for animation loop
  const stateRef = useRef(state);
  stateRef.current = state;
  const micLevelRef = useRef(micLevel);
  micLevelRef.current = micLevel;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const assistantRef = useRef(assistant);
  assistantRef.current = assistant;
  const pulseNonceRef = useRef(pulseNonce);
  pulseNonceRef.current = pulseNonce;

  const clickBurstRef = useRef(0);

  useEffect(() => {
    if (pulseNonce > 0) {
      clickBurstRef.current = 1.0;
    }
  }, [pulseNonce]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isHania = assistant === 'hania';

    // Theme color palettes matched to Jarvis (golden-amber) vs Hania (rose-magenta)
    const palette = isHania
      ? {
          glowInner: 'rgba(255, 235, 245, 1)',
          glowMid: 'rgba(244, 114, 182, 0.65)',
          glowOuter: 'rgba(219, 39, 119, 0.16)',
          glowColor: 0xf472b6,
          innerAuraInner: 'rgba(255, 255, 255, 1)',
          innerAuraMid: 'rgba(251, 207, 232, 0.55)',
          innerAuraOuter: 'rgba(244, 63, 94, 0.25)',
          innerAuraColor: 0xffe4e6,
          coreWire: 0xec4899,
          latticeWire: 0xfbcfe8,
          coreWhite: 0xffffff,
          filament1: 0xfff1f2,
          filament2: 0xf43f5e,
          particles: 0xf472b6,
          sparks: 0xffe4e6,
        }
      : {
          glowInner: 'rgba(255, 245, 225, 1)',
          glowMid: 'rgba(255, 175, 55, 0.65)',
          glowOuter: 'rgba(245, 138, 75, 0.16)',
          glowColor: 0xf59e0b,
          innerAuraInner: 'rgba(255, 255, 255, 1)',
          innerAuraMid: 'rgba(254, 215, 170, 0.55)',
          innerAuraOuter: 'rgba(245, 158, 11, 0.25)',
          innerAuraColor: 0xfff7ed,
          coreWire: 0xf59e0b,
          latticeWire: 0xfde68a,
          coreWhite: 0xffffff,
          filament1: 0xfffbeb,
          filament2: 0xf59e0b,
          particles: 0xfbbf24,
          sparks: 0xffedd5,
        };

    const width = container.clientWidth || 380;
    const height = container.clientHeight || 380;

    // 1. Scene & Perspective Camera
    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 1000);
    let targetCameraZ = 7.8;
    camera.position.z = targetCameraZ;

    // 2. WebGL Renderer with Alpha transparency & safe fallback on restricted devices
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return undefined;
    }
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // 3. Root Hologram Group
    const hologramGroup = new THREE.Group();
    scene.add(hologramGroup);

    // 4. Volumetric Energy Glow Sprite (Core Aura)
    const glowTex = createGlowTexture(palette.glowInner, palette.glowMid, palette.glowOuter);
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: palette.glowColor,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.scale.set(5.4, 5.4, 1);
    hologramGroup.add(glowSprite);

    // 5. Intense Hot-White Inner Plasma Halo
    const innerAuraTex = createGlowTexture(
      palette.innerAuraInner,
      palette.innerAuraMid,
      palette.innerAuraOuter,
    );
    const innerAuraMat = new THREE.SpriteMaterial({
      map: innerAuraTex,
      color: palette.innerAuraColor,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerAuraSprite = new THREE.Sprite(innerAuraMat);
    innerAuraSprite.scale.set(2.4, 2.4, 1);
    hologramGroup.add(innerAuraSprite);

    // 6. Central Energetic Icosahedron Core Wireframe Mesh
    const coreGeo = new THREE.IcosahedronGeometry(1.12, 4);
    const coreMat = new THREE.MeshBasicMaterial({
      color: palette.coreWire,
      wireframe: true,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    hologramGroup.add(coreMesh);

    // 7. Secondary Counter-Rotating Inner Neural Lattice
    const latticeGeo = new THREE.IcosahedronGeometry(0.86, 2);
    const latticeMat = new THREE.MeshBasicMaterial({
      color: palette.latticeWire,
      wireframe: true,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
    });
    const innerLattice = new THREE.Mesh(latticeGeo, latticeMat);
    hologramGroup.add(innerLattice);

    // 8. Intense Inner Plasma Sphere
    const innerCoreGeo = new THREE.IcosahedronGeometry(0.48, 3);
    const innerCoreMat = new THREE.MeshBasicMaterial({
      color: palette.coreWhite,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
    });
    const innerEnergy = new THREE.Mesh(innerCoreGeo, innerCoreMat);
    innerLattice.add(innerEnergy);

    // 9. Organic Internal Energy Filaments (6 curved neural arcs)
    const coreFilaments: THREE.Line[] = [];
    const filamentSpeeds: { speedX: number; speedY: number }[] = [];

    for (let i = 0; i < 6; i++) {
      const curvePoints: THREE.Vector3[] = [];
      const segments = 24;
      const baseRadius = 0.52 + Math.random() * 0.42;
      const angleOffset = (i / 6) * Math.PI * 2;
      const tilt = (Math.random() - 0.5) * Math.PI;

      for (let j = 0; j <= segments; j++) {
        const t = (j / segments) * Math.PI * 2;
        const wave = Math.sin(t * 3 + i) * 0.12;
        const r = baseRadius + wave;
        const x = r * Math.cos(t + angleOffset);
        const y = r * Math.sin(t + angleOffset) * Math.cos(tilt);
        const z = r * Math.sin(t + angleOffset) * Math.sin(tilt);
        curvePoints.push(new THREE.Vector3(x, y, z));
      }

      const fGeo = new THREE.BufferGeometry().setFromPoints(curvePoints);
      const fMat = new THREE.LineBasicMaterial({
        color: i % 2 === 0 ? palette.filament1 : palette.filament2,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
      });
      const filament = new THREE.Line(fGeo, fMat);
      hologramGroup.add(filament);
      coreFilaments.push(filament);
      filamentSpeeds.push({
        speedX: (Math.random() - 0.5) * 0.025,
        speedY: 0.012 + Math.random() * 0.02,
      });
    }

    // 10. High-Density Voice-Reactive Particle Sphere (2,800 particles)
    const particleCount = 2800;
    const particleGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);
    const originalParticlePositions: { x: number; y: number; z: number }[] = [];

    for (let i = 0; i < particleCount; i++) {
      const radius = 1.48 + (Math.random() - 0.5) * 0.24;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 2 - 1);

      const x = radius * Math.sin(phi) * Math.cos(theta);
      const y = radius * Math.sin(phi) * Math.sin(theta);
      const z = radius * Math.cos(phi);

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      originalParticlePositions.push({ x, y, z });
    }

    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: palette.particles,
      size: 0.034,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particleSystem = new THREE.Points(particleGeo, particleMat);
    hologramGroup.add(particleSystem);

    // 11. Ambient Orbiting Energy Sparks (320 particles)
    const sparkCount = 320;
    const sparkGeo = new THREE.BufferGeometry();
    const sparkPos = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      const r = 1.9 + Math.random() * 2.4;
      const t = Math.random() * Math.PI * 2;
      const p = Math.acos(Math.random() * 2 - 1);
      sparkPos[i * 3] = r * Math.sin(p) * Math.cos(t);
      sparkPos[i * 3 + 1] = r * Math.sin(p) * Math.sin(t);
      sparkPos[i * 3 + 2] = r * Math.cos(p);
    }
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: palette.sparks,
      size: 0.024,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkSystem = new THREE.Points(sparkGeo, sparkMat);
    hologramGroup.add(sparkSystem);

    // Interactive Camera Drag & Wheel Controls
    let isDragging = false;
    let previousMousePosition = { x: 0, y: 0 };
    let targetRotationX = 0.2;
    let targetRotationY = 0;

    const onPointerDown = (x: number, y: number) => {
      isDragging = true;
      previousMousePosition = { x, y };
    };

    const onPointerMove = (x: number, y: number) => {
      if (!isDragging) return;
      const deltaX = x - previousMousePosition.x;
      const deltaY = y - previousMousePosition.y;
      targetRotationY += deltaX * 0.008;
      targetRotationX += deltaY * 0.008;
      previousMousePosition = { x, y };
    };

    const onPointerUp = () => {
      isDragging = false;
    };

    const handleMouseDown = (e: MouseEvent) => {
      onPointerDown(e.clientX, e.clientY);
    };

    const handleMouseMove = (e: MouseEvent) => {
      onPointerMove(e.clientX, e.clientY);
    };

    const handleMouseUp = () => {
      onPointerUp();
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        onPointerDown(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        onPointerMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const handleTouchEnd = () => {
      onPointerUp();
    };

    const handleWheel = (e: WheelEvent) => {
      targetCameraZ += e.deltaY * 0.005;
      targetCameraZ = Math.max(4.0, Math.min(13, targetCameraZ));
    };

    container.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd);
    container.addEventListener('wheel', handleWheel, { passive: true });

    // Handle Resize + ResizeObserver for responsive Home variants
    const handleResize = () => {
      if (!container) return;
      const newW = container.clientWidth || 380;
      const newH = container.clientHeight || 380;
      camera.aspect = newW / newH;
      camera.updateProjectionMatrix();
      renderer.setSize(newW, newH);
    };
    window.addEventListener('resize', handleResize);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    ro?.observe(container);

    // Audio Analysis buffer
    const freqData = new Uint8Array(128);

    // 12. Animation Loop
    let animationFrameId: number;
    let simPhase = 0;

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);

      const time = performance.now() * 0.001;
      const currentState = stateRef.current;
      const currentMuted = mutedRef.current;

      // Smooth camera zoom & ambient rotation
      camera.position.z += (targetCameraZ - camera.position.z) * 0.08;
      if (!isDragging) {
        targetRotationY += 0.003;
      }
      hologramGroup.rotation.x += (targetRotationX - hologramGroup.rotation.x) * 0.06;
      hologramGroup.rotation.y += (targetRotationY - hologramGroup.rotation.y) * 0.06;

      // Click burst decay
      if (clickBurstRef.current > 0.01) {
        clickBurstRef.current *= 0.92;
      } else {
        clickBurstRef.current = 0;
      }

      // Compute audio energy level (0.0 to 1.0)
      let avgEnergy = 0;

      // Check real audio analysers (output when AI speaks, input when user talks)
      const activeAnalyser =
        currentState === 'speaking'
          ? outputAnalyserRef.current
          : !currentMuted && (currentState === 'listening' || micLevelRef.current > 0.02)
            ? inputAnalyserRef.current
            : null;

      if (activeAnalyser) {
        try {
          activeAnalyser.getByteFrequencyData(freqData);
          let sum = 0;
          for (let i = 0; i < freqData.length; i++) {
            sum += freqData[i];
          }
          avgEnergy = sum / freqData.length / 255;
        } catch {
          avgEnergy = 0;
        }
      }

      // Synthesize organic waves when active without analyser or in thinking mode
      if (currentState === 'thinking') {
        simPhase += 0.08;
        const wave = Math.sin(simPhase * 1.8) * Math.cos(simPhase * 0.9);
        avgEnergy = Math.max(avgEnergy, 0.22 + Math.abs(wave) * 0.45);
      } else if (currentState === 'speaking' && avgEnergy < 0.05) {
        simPhase += 0.095;
        const speechWave =
          Math.sin(simPhase) * Math.sin(simPhase * 2.4) * Math.cos(simPhase * 0.55);
        avgEnergy = Math.max(0.12, Math.abs(speechWave) * 0.85);
      } else if (currentState === 'listening' && !currentMuted && micLevelRef.current > 0) {
        avgEnergy = Math.max(avgEnergy, micLevelRef.current * 0.75);
      }

      // Add click burst
      avgEnergy = Math.min(1.0, avgEnergy + clickBurstRef.current * 0.5);

      // Animate Energetic Core & Volumetric Glow
      const idlePulse = Math.sin(time * 2.5) * 0.04;
      const scalePulse = 1 + idlePulse + avgEnergy * 0.62;
      coreMesh.scale.set(scalePulse, scalePulse, scalePulse);
      coreMesh.rotation.y += 0.01 + avgEnergy * 0.06;
      coreMesh.rotation.z += 0.006 + avgEnergy * 0.04;

      // Counter-rotating inner lattice
      const latticeScale = 1 + Math.sin(time * 4) * 0.05 + avgEnergy * 0.48;
      innerLattice.scale.set(latticeScale, latticeScale, latticeScale);
      innerLattice.rotation.y -= 0.018 + avgEnergy * 0.09;
      innerLattice.rotation.x += 0.01 + avgEnergy * 0.05;

      // Animate organic internal energy filaments
      for (let i = 0; i < coreFilaments.length; i++) {
        const fil = coreFilaments[i];
        const sp = filamentSpeeds[i];
        fil.rotation.x += sp.speedX * (1 + avgEnergy * 5);
        fil.rotation.y += sp.speedY * (1 + avgEnergy * 5);
        const fScale = 1 + avgEnergy * 0.45;
        fil.scale.set(fScale, fScale, fScale);
        (fil.material as THREE.LineBasicMaterial).opacity = 0.35 + avgEnergy * 0.65;
      }

      const innerScale = 0.88 + Math.sin(time * 7) * 0.1 + avgEnergy * 0.45;
      innerEnergy.scale.set(innerScale, innerScale, innerScale);

      const innerAuraScale = 2.3 + Math.sin(time * 4.5) * 0.25 + avgEnergy * 1.9;
      innerAuraSprite.scale.set(innerAuraScale, innerAuraScale, 1);

      const glowScale = 5.0 + Math.sin(time * 3) * 0.35 + avgEnergy * 3.2;
      glowSprite.scale.set(glowScale, glowScale, 1);

      // Animate High-Density Organic Particle Shell
      const posAttr = particleSystem.geometry.attributes.position;
      const posArray = posAttr.array as Float32Array;
      for (let i = 0; i < originalParticlePositions.length; i++) {
        const orig = originalParticlePositions[i];
        let audioBoost = 0;

        if (activeAnalyser) {
          const binIndex = i % freqData.length;
          audioBoost = (freqData[binIndex] / 255) * 0.95;
        } else if (avgEnergy > 0.08) {
          audioBoost = avgEnergy * (0.4 + 0.55 * Math.sin(i * 0.08 + simPhase * 2.2));
        } else {
          audioBoost = Math.sin(time * 2 + i * 0.05) * 0.035;
        }

        const targetScale = 1 + audioBoost;
        posArray[i * 3] = orig.x * targetScale;
        posArray[i * 3 + 1] = orig.y * targetScale;
        posArray[i * 3 + 2] = orig.z * targetScale;
      }
      posAttr.needsUpdate = true;
      particleSystem.rotation.y -= 0.004 + avgEnergy * 0.015;

      // Rotate ambient energy sparks
      sparkSystem.rotation.y += 0.002 + avgEnergy * 0.01;
      sparkSystem.rotation.x -= 0.001;

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(animationFrameId);
      ro?.disconnect();
      window.removeEventListener('resize', handleResize);
      container.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      container.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('wheel', handleWheel);

      // Dispose Three.js resources
      glowTex.dispose();
      glowMat.dispose();
      innerAuraTex.dispose();
      innerAuraMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      latticeGeo.dispose();
      latticeMat.dispose();
      innerCoreGeo.dispose();
      innerCoreMat.dispose();
      coreFilaments.forEach((fil) => {
        fil.geometry.dispose();
        (fil.material as THREE.Material).dispose();
      });
      particleGeo.dispose();
      particleMat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [assistant]);

  const sizeClasses =
    variant === 'home-compact'
      ? 'h-[118px] w-[118px] sm:h-[140px] sm:w-[140px]'
      : variant === 'home-stage'
        ? 'h-[210px] w-[210px] sm:h-[250px] sm:w-[250px]'
        : 'h-[340px] w-[340px] sm:h-[420px] sm:w-[420px] md:h-[460px] md:w-[460px]';

  return (
    <div
      data-testid={testId}
      data-assistant={assistant}
      onClick={onClick}
      className={`relative flex shrink-0 cursor-grab items-center justify-center active:cursor-grabbing ${sizeClasses}`}
    >
      <div
        ref={containerRef}
        className="h-full w-full select-none"
        style={{ touchAction: 'none' }}
      />
    </div>
  );
};
