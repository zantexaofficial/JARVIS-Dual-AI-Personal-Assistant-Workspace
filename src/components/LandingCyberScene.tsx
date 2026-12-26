import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type CyberPersonaMode = 'both' | 'jarvis' | 'hania';

interface LandingCyberSceneProps {
  persona: CyberPersonaMode;
  voicePreviewActive: boolean;
  resetSignal: number;
  onPersonaSelect: (mode: CyberPersonaMode) => void;
  onResetComplete?: () => void;
}

const _pointer = new THREE.Vector2();
const _targetScaleJ = new THREE.Vector3();
const _targetScaleH = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = debugExt
      ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererName);
  } catch {
    return true;
  }
}

export const LandingCyberScene: React.FC<LandingCyberSceneProps> = ({
  persona,
  voicePreviewActive,
  resetSignal,
  onPersonaSelect,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const personaRef = useRef<CyberPersonaMode>(persona);
  personaRef.current = persona;
  const voiceActiveRef = useRef<boolean>(voicePreviewActive);
  voiceActiveRef.current = voicePreviewActive;
  const onPersonaSelectRef = useRef(onPersonaSelect);
  onPersonaSelectRef.current = onPersonaSelect;

  const dragRotRef = useRef({ x: 0, y: 0 });
  const prevResetSignalRef = useRef(resetSignal);

  useEffect(() => {
    if (resetSignal !== prevResetSignalRef.current) {
      prevResetSignalRef.current = resetSignal;
      dragRotRef.current.x = 0;
      dragRotRef.current.y = 0;
    }
  }, [resetSignal]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x070709, 0.045);

    const camera = new THREE.PerspectiveCamera(
      48,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      100,
    );
    camera.position.set(0, 0, window.innerWidth < 640 ? 14 : 11);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Dramatic Rim Lighting matching reference HTML
    const ambient = new THREE.AmbientLight(0x222230, 1.2);
    scene.add(ambient);

    const jLight = new THREE.PointLight(0xff8a3d, 6, 25);
    jLight.position.set(-5, 3, 5);
    scene.add(jLight);

    const hLight = new THREE.PointLight(0xe05b88, 6, 25);
    hLight.position.set(5, -3, 5);
    scene.add(hLight);

    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    const disposables: Array<{ dispose: () => void }> = [];

    // JARVIS 3D Core (Faceted Metallic Sphere + Wireframe Shell + Halo Ring)
    const jarvisCore = new THREE.Group();
    const coreGeo = new THREE.IcosahedronGeometry(1.45, 2);
    const jSolidMat = new THREE.MeshPhysicalMaterial({
      color: 0xff7b29,
      emissive: 0x5c1f00,
      emissiveIntensity: 0.7,
      metalness: 0.85,
      roughness: 0.2,
      flatShading: true,
    });
    const jMesh = new THREE.Mesh(coreGeo, jSolidMat);
    jMesh.userData.persona = 'jarvis';

    const jWireGeo = new THREE.IcosahedronGeometry(1.85, 1);
    const jWireMat = new THREE.MeshBasicMaterial({
      color: 0xffa666,
      wireframe: true,
      transparent: true,
      opacity: 0.22,
    });
    const jWire = new THREE.Mesh(jWireGeo, jWireMat);
    jWire.userData.persona = 'jarvis';

    const haloGeo = new THREE.TorusGeometry(2.15, 0.015, 12, 80);
    const jHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffa666,
      transparent: true,
      opacity: 0.45,
    });
    const jHalo = new THREE.Mesh(haloGeo, jHaloMat);
    jHalo.rotation.x = Math.PI / 2.2;

    const nodeGeo = new THREE.SphereGeometry(0.11, 12, 12);
    const jNodeMat = new THREE.MeshBasicMaterial({ color: 0xffd1a8 });
    const jNode = new THREE.Mesh(nodeGeo, jNodeMat);
    jNode.position.set(2.15, 0, 0);
    jHalo.add(jNode);

    jarvisCore.add(jMesh, jWire, jHalo);
    jarvisCore.position.set(-2.6, 0, 0);
    worldGroup.add(jarvisCore);

    // HANIA 3D Core (Faceted Metallic Sphere + Wireframe Shell + Halo Ring)
    const haniaCore = new THREE.Group();
    const hSolidMat = new THREE.MeshPhysicalMaterial({
      color: 0xe05b88,
      emissive: 0x4a0e25,
      emissiveIntensity: 0.7,
      metalness: 0.85,
      roughness: 0.2,
      flatShading: true,
    });
    const hMesh = new THREE.Mesh(coreGeo, hSolidMat);
    hMesh.userData.persona = 'hania';

    const hWireMat = new THREE.MeshBasicMaterial({
      color: 0xf48fb1,
      wireframe: true,
      transparent: true,
      opacity: 0.22,
    });
    const hWire = new THREE.Mesh(jWireGeo, hWireMat);
    hWire.userData.persona = 'hania';

    const hHaloMat = new THREE.MeshBasicMaterial({
      color: 0xf48fb1,
      transparent: true,
      opacity: 0.45,
    });
    const hHalo = new THREE.Mesh(haloGeo, hHaloMat);
    hHalo.rotation.x = -Math.PI / 2.2;

    const hNodeMat = new THREE.MeshBasicMaterial({ color: 0xffc6db });
    const hNode = new THREE.Mesh(nodeGeo, hNodeMat);
    hNode.position.set(-2.15, 0, 0);
    hHalo.add(hNode);

    haniaCore.add(hMesh, hWire, hHalo);
    haniaCore.position.set(2.6, 0, 0);
    worldGroup.add(haniaCore);

    disposables.push(
      coreGeo,
      jSolidMat,
      jWireGeo,
      jWireMat,
      haloGeo,
      jHaloMat,
      nodeGeo,
      jNodeMat,
      hSolidMat,
      hWireMat,
      hHaloMat,
      hNodeMat,
    );

    // Subtle Glowing Neural Bridge connecting JARVIS & HANIA
    const bridgeGeo = new THREE.BufferGeometry().setFromPoints([
      jarvisCore.position.clone(),
      new THREE.Vector3(0, 0.4, 0),
      haniaCore.position.clone(),
    ]);
    const bridgeMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
    });
    const neuralBridge = new THREE.Line(bridgeGeo, bridgeMat);
    worldGroup.add(neuralBridge);
    disposables.push(bridgeGeo, bridgeMat);

    // Orbital Gyroscopic Rings uniting the two minds
    const gyroRings = new THREE.Group();
    const ring1Geo = new THREE.TorusGeometry(4.4, 0.02, 16, 120);
    const ring1Mat = new THREE.MeshBasicMaterial({
      color: 0xff8a3d,
      transparent: true,
      opacity: 0.28,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.rotation.x = Math.PI / 2.6;

    const ring2Geo = new THREE.TorusGeometry(5.1, 0.015, 16, 120);
    const ring2Mat = new THREE.MeshBasicMaterial({
      color: 0xe05b88,
      transparent: true,
      opacity: 0.24,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.rotation.x = -Math.PI / 2.8;
    ring2.rotation.y = Math.PI / 5;

    gyroRings.add(ring1, ring2);
    worldGroup.add(gyroRings);
    disposables.push(ring1Geo, ring1Mat, ring2Geo, ring2Mat);

    // Deep Space Particle Starfield
    const particleCount = 600;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    const cJ = new THREE.Color(0xff8a3d);
    const cH = new THREE.Color(0xe05b88);
    const cW = new THREE.Color(0xffffff);

    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 32;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 28;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 22;
      const pick = i % 3 === 0 ? cJ : i % 3 === 1 ? cH : cW;
      colors[i * 3] = pick.r;
      colors[i * 3 + 1] = pick.g;
      colors[i * 3 + 2] = pick.b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.075,
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
    });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);
    disposables.push(starGeo, starMat);

    // Input & Parallax State
    let mouseX = 0;
    let mouseY = 0;
    let isDragging = false;
    let prevX = 0;
    let prevY = 0;
    let dragMoved = false;
    let scrollProgress = 0;
    let lastHoverTime = 0;
    const raycaster = new THREE.Raycaster();

    const onResize = () => {
      camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      camera.position.z = window.innerWidth < 640 ? 14 : 11;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };

    const onScroll = () => {
      const maxScroll = Math.max(1, document.body.scrollHeight - window.innerHeight);
      scrollProgress = window.scrollY / maxScroll;
    };

    const onMouseMove = (e: MouseEvent) => {
      mouseX = (e.clientX / window.innerWidth) * 2 - 1;
      mouseY = -(e.clientY / window.innerHeight) * 2 + 1;
      if (isDragging) {
        const dx = e.clientX - prevX;
        const dy = e.clientY - prevY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragMoved = true;
        dragRotRef.current.y += dx * 0.006;
        dragRotRef.current.x += dy * 0.006;
        prevX = e.clientX;
        prevY = e.clientY;
      } else {
        const now = performance.now();
        if (now - lastHoverTime < 45) return;
        lastHoverTime = now;
        _pointer.set(mouseX, mouseY);
        raycaster.setFromCamera(_pointer, camera);
        const hits = raycaster.intersectObjects(
          [...jarvisCore.children, ...haniaCore.children],
          false,
        );
        renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      isDragging = true;
      dragMoved = false;
      prevX = e.clientX;
      prevY = e.clientY;
      renderer.domElement.style.cursor = 'grabbing';
    };

    const onMouseUp = () => {
      isDragging = false;
      renderer.domElement.style.cursor = 'grab';
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        isDragging = true;
        dragMoved = false;
        prevX = e.touches[0].clientX;
        prevY = e.touches[0].clientY;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (isDragging && e.touches.length === 1) {
        const dx = e.touches[0].clientX - prevX;
        const dy = e.touches[0].clientY - prevY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragMoved = true;
        dragRotRef.current.y += dx * 0.007;
        dragRotRef.current.x += dy * 0.007;
        prevX = e.touches[0].clientX;
        prevY = e.touches[0].clientY;
      }
    };

    const onTouchEnd = () => {
      isDragging = false;
    };

    const onCanvasClick = (e: MouseEvent) => {
      if (dragMoved) return;
      _pointer.set(
        (e.clientX / window.innerWidth) * 2 - 1,
        -(e.clientY / window.innerHeight) * 2 + 1,
      );
      raycaster.setFromCamera(_pointer, camera);
      const hits = raycaster.intersectObjects(
        [...jarvisCore.children, ...haniaCore.children],
        false,
      );
      if (hits.length > 0 && hits[0].object.userData.persona) {
        onPersonaSelectRef.current(hits[0].object.userData.persona as CyberPersonaMode);
      }
    };

    const onDoubleClick = () => {
      dragRotRef.current.x = 0;
      dragRotRef.current.y = 0;
      onPersonaSelectRef.current('both');
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    renderer.domElement.addEventListener('touchstart', onTouchStart, { passive: true });
    renderer.domElement.addEventListener('touchmove', onTouchMove, { passive: true });
    renderer.domElement.addEventListener('touchend', onTouchEnd, { passive: true });
    renderer.domElement.addEventListener('click', onCanvasClick);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const startMs = performance.now();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) {
              if (sync) gl.deleteSync(sync);
              return;
            }
            const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
            if (status === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 80);
            }
          };
          frameId = window.setTimeout(poll, 5);
          return;
        }
      } catch {
        // fallback below
      }
      frameId = window.setTimeout(cb, 85);
    }

    const animate = () => {
      if (disposed) return;
      const t = (performance.now() - startMs) / 1000;
      const mode = personaRef.current;

      worldGroup.rotation.y +=
        (mouseX * 0.25 + dragRotRef.current.y + scrollProgress * 1.4 - worldGroup.rotation.y) *
        0.05;
      worldGroup.rotation.x +=
        (-mouseY * 0.18 + dragRotRef.current.x + scrollProgress * 0.5 - worldGroup.rotation.x) *
        0.05;

      jarvisCore.rotation.y = t * 0.35;
      jarvisCore.rotation.x = t * 0.2;
      haniaCore.rotation.y = -t * 0.35;
      haniaCore.rotation.x = -t * 0.2;

      gyroRings.rotation.z = t * 0.15;
      gyroRings.rotation.x = Math.sin(t * 0.3) * 0.25;

      starField.rotation.y = t * 0.02;

      const jTargetX = mode === 'jarvis' ? 0 : mode === 'hania' ? -4.2 : -2.6;
      const hTargetX = mode === 'hania' ? 0 : mode === 'jarvis' ? 4.2 : 2.6;
      const jTargetScale = mode === 'jarvis' ? 1.32 : mode === 'hania' ? 0.65 : 1.0;
      const hTargetScale = mode === 'hania' ? 1.32 : mode === 'jarvis' ? 0.65 : 1.0;
      const pulse = voiceActiveRef.current ? 1 + Math.sin(t * 9) * 0.08 : 1;

      jarvisCore.position.x += (jTargetX - jarvisCore.position.x) * 0.06;
      jarvisCore.position.y = Math.sin(t * 1.2) * 0.28;
      _targetScaleJ.setScalar(jTargetScale * pulse);
      jarvisCore.scale.lerp(_targetScaleJ, 0.06);

      haniaCore.position.x += (hTargetX - haniaCore.position.x) * 0.06;
      haniaCore.position.y = Math.cos(t * 1.2) * 0.28;
      _targetScaleH.setScalar(hTargetScale * pulse);
      haniaCore.scale.lerp(_targetScaleH, 0.06);

      const posAttr = neuralBridge.geometry.attributes.position as THREE.BufferAttribute;
      posAttr.setXYZ(0, jarvisCore.position.x, jarvisCore.position.y, jarvisCore.position.z);
      posAttr.setXYZ(1, 0, Math.sin(t * 1.8) * 0.45, Math.cos(t * 1.2) * 0.35);
      posAttr.setXYZ(2, haniaCore.position.x, haniaCore.position.y, haniaCore.position.z);
      posAttr.needsUpdate = true;
      bridgeMat.opacity = mode === 'both' ? 0.28 : 0.12;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(animate);
      } else {
        frameId = requestAnimationFrame(animate);
      }
    };

    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      renderer.domElement.removeEventListener('touchstart', onTouchStart);
      renderer.domElement.removeEventListener('touchmove', onTouchMove);
      renderer.domElement.removeEventListener('touchend', onTouchEnd);
      renderer.domElement.removeEventListener('click', onCanvasClick);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);

      envTarget.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div id="bg-3d-canvas" ref={containerRef} data-testid="landing-three-hero" />;
};
