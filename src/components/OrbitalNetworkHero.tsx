import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

interface OrbitalNetworkHeroProps {
  className?: string;
  riskRatio?: number;
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function createGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, innerHex);
  grad.addColorStop(0.32, midHex);
  grad.addColorStop(1, 'rgba(9, 10, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function OrbitalNetworkHero({ className = '', riskRatio = 0.14 }: OrbitalNetworkHeroProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const riskRatioRef = useRef(riskRatio);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    riskRatioRef.current = riskRatio;
  }, [riskRatio]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let renderer: THREE.WebGLRenderer | null = null;
    let frameId = 0;
    let disposed = false;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setFallback(true);
      return;
    }

    const r = renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.18;
    r.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    r.setClearColor(0x090a12, 0);

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 520;
    r.setSize(width, height);
    r.domElement.style.display = 'block';
    r.domElement.style.width = '100%';
    r.domElement.style.height = '100%';
    container.appendChild(r.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x090a12, 0.042);

    const pmrem = new THREE.PMREMGenerator(r);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 80);
    camera.position.set(0, 1.4, 11.4);

    // Three-point studio lighting + purple/teal rim contrast
    const keyLight = new THREE.DirectionalLight(0xeee8ff, 2.5);
    keyLight.position.set(6, 7, 8);
    scene.add(keyLight);

    const fillLight = new THREE.HemisphereLight(0xa855f7, 0x071a1a, 1.0);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x00d5c0, 2.0);
    rimLight.position.set(-7, -2, -6);
    scene.add(rimLight);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // Soft procedural volumetric glow halos (zero external assets)
    const purpleGlowTex = createGlowTexture('rgba(168,85,247,0.58)', 'rgba(168,85,247,0.18)');
    const tealGlowTex = createGlowTexture('rgba(0,213,192,0.52)', 'rgba(0,213,192,0.14)');
    const haloMatPurple = new THREE.SpriteMaterial({
      map: purpleGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.72,
    });
    const haloSpritePurple = new THREE.Sprite(haloMatPurple);
    haloSpritePurple.scale.set(6.2, 6.2, 1);
    rootGroup.add(haloSpritePurple);

    const haloMatTeal = new THREE.SpriteMaterial({
      map: tealGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.42,
    });
    const haloSpriteTeal = new THREE.Sprite(haloMatTeal);
    haloSpriteTeal.scale.set(8.6, 8.6, 1);
    haloSpriteTeal.position.set(0.4, -0.2, -1.2);
    rootGroup.add(haloSpriteTeal);

    // Animated 3D TRACE Emblem Sculpture (composite 3-scale geometry matching TRACE logo)
    const coreGroup = new THREE.Group();
    rootGroup.add(coreGroup);

    const innerGeo = new THREE.IcosahedronGeometry(0.92, 1);
    const innerMat = new THREE.MeshPhysicalMaterial({
      color: 0x161228,
      emissive: 0x7e22ce,
      emissiveIntensity: 0.52,
      metalness: 0.9,
      roughness: 0.18,
      clearcoat: 1.0,
      flatShading: true,
    });
    coreGroup.add(new THREE.Mesh(innerGeo, innerMat));

    const coreWireGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.24, 1));
    const coreWireMat = new THREE.LineBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.65,
    });
    coreGroup.add(new THREE.LineSegments(coreWireGeo, coreWireMat));

    // Inner crossed orbital emblem rings matching the 2D TRACE brand mark
    const emblemRingAGeo = new THREE.TorusGeometry(1.75, 0.048, 16, 96);
    const emblemRingAMat = new THREE.MeshPhysicalMaterial({
      color: 0xa855f7,
      emissive: 0xa855f7,
      emissiveIntensity: 0.72,
      metalness: 0.85,
      roughness: 0.16,
      clearcoat: 0.8,
    });
    const emblemRingA = new THREE.Mesh(emblemRingAGeo, emblemRingAMat);
    emblemRingA.rotation.set(1.08, 0.45, 0);
    coreGroup.add(emblemRingA);

    const emblemRingBGeo = new THREE.TorusGeometry(1.62, 0.036, 16, 96);
    const emblemRingBMat = new THREE.MeshPhysicalMaterial({
      color: 0x00d5c0,
      emissive: 0x00d5c0,
      emissiveIntensity: 0.68,
      metalness: 0.8,
      roughness: 0.18,
    });
    const emblemRingB = new THREE.Mesh(emblemRingBGeo, emblemRingBMat);
    emblemRingB.rotation.set(-0.92, 0.58, 0.35);
    coreGroup.add(emblemRingB);

    // Three orbital accent beacons anchored to the emblem rings
    const beaconGeo = new THREE.SphereGeometry(0.16, 16, 16);
    const beaconMatTeal = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x00d5c0,
      emissiveIntensity: 1.4,
      roughness: 0.12,
    });
    const beaconMatViolet = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xc084fc,
      emissiveIntensity: 1.35,
      roughness: 0.12,
    });
    const b1 = new THREE.Mesh(beaconGeo, beaconMatTeal);
    b1.position.set(1.75, 0, 0);
    emblemRingA.add(b1);

    const b2 = new THREE.Mesh(beaconGeo, beaconMatViolet);
    b2.position.set(-1.62, 0, 0);
    emblemRingB.add(b2);

    // Central bright nucleus
    const nucleusGeo = new THREE.OctahedronGeometry(0.36, 0);
    const nucleusMat = new THREE.MeshStandardMaterial({
      color: 0xf0eff8,
      emissive: 0x00d5c0,
      emissiveIntensity: 0.9,
      roughness: 0.12,
      metalness: 0.5,
    });
    coreGroup.add(new THREE.Mesh(nucleusGeo, nucleusMat));

    // Outer network orbital tracks
    const ringConfigs = [
      { radius: 2.75, tube: 0.018, color: 0xa855f7, opacity: 0.58, rotX: 1.15, rotY: 0.28, speed: 0.14 },
      { radius: 3.6, tube: 0.015, color: 0x00d5c0, opacity: 0.48, rotX: 1.36, rotY: -0.45, speed: -0.1 },
      { radius: 4.55, tube: 0.012, color: 0x8b6ad6, opacity: 0.3, rotX: 0.98, rotY: 0.65, speed: 0.07 },
      { radius: 5.35, tube: 0.01, color: 0x00d5c0, opacity: 0.2, rotX: 1.48, rotY: -0.18, speed: -0.045 },
    ];
    const ringMeshes: Array<{ mesh: THREE.Mesh; speed: number }> = [];
    const ringGeos: THREE.BufferGeometry[] = [];
    const ringMats: THREE.Material[] = [];

    ringConfigs.forEach((rc) => {
      const g = new THREE.TorusGeometry(rc.radius, rc.tube, 12, 128);
      const m = new THREE.MeshStandardMaterial({
        color: rc.color,
        emissive: rc.color,
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.7,
        transparent: true,
        opacity: rc.opacity,
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.rotation.set(rc.rotX, rc.rotY, 0);
      rootGroup.add(mesh);
      ringMeshes.push({ mesh, speed: rc.speed });
      ringGeos.push(g);
      ringMats.push(m);
    });

    // Interconnected orbital financial network nodes (InstancedMesh)
    const nodeCount = 52;
    const nodePositions: THREE.Vector3[] = [];
    const nodeBaseAngles: number[] = [];
    const nodeRadii: number[] = [];
    const nodeElevations: number[] = [];
    const nodeSpeeds: number[] = [];
    const nodeTypes: number[] = [];

    let seed = 918273;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < nodeCount; i++) {
      const ringBand = i % 4;
      const radius = 2.4 + ringBand * 0.98 + (rand() - 0.5) * 0.48;
      const angle = (i / nodeCount) * Math.PI * 2 + rand() * 0.55;
      const elev = (rand() - 0.5) * 2.6;
      nodeRadii.push(radius);
      nodeBaseAngles.push(angle);
      nodeElevations.push(elev);
      nodeSpeeds.push((ringBand % 2 === 0 ? 1 : -1) * (0.045 + rand() * 0.055));
      nodePositions.push(new THREE.Vector3(Math.cos(angle) * radius, elev, Math.sin(angle) * radius));
      const t = rand();
      nodeTypes.push(t > 0.91 ? 3 : t > 0.78 ? 2 : t > 0.36 ? 1 : 0);
    }

    const nodeGeo = new THREE.SphereGeometry(0.115, 14, 14);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.2,
      metalness: 0.3,
      emissive: 0x2c1b4f,
      emissiveIntensity: 0.48,
    });
    const instancedNodes = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
    instancedNodes.frustumCulled = false;

    const paletteHex = [0x00d5c0, 0xa855f7, 0xf49a45, 0xff5364];
    for (let i = 0; i < nodeCount; i++) {
      _color.setHex(paletteHex[nodeTypes[i]]);
      instancedNodes.setColorAt(i, _color);
    }
    if (instancedNodes.instanceColor) instancedNodes.instanceColor.needsUpdate = true;
    rootGroup.add(instancedNodes);

    // Connected vector edges
    const edgePairs: Array<[number, number]> = [];
    for (let i = 0; i < nodeCount; i++) {
      edgePairs.push([i, (i + 3) % nodeCount]);
      if (i % 2 === 0) edgePairs.push([i, (i + 7) % nodeCount]);
      if (i % 5 === 0) edgePairs.push([i, (i + 13) % nodeCount]);
    }

    const edgePositions = new Float32Array(edgePairs.length * 6);
    const edgeColors = new Float32Array(edgePairs.length * 6);
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgePositions, 3));
    edgeGeo.setAttribute('color', new THREE.BufferAttribute(edgeColors, 3));
    const edgeMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    rootGroup.add(new THREE.LineSegments(edgeGeo, edgeMat));

    // Travelling light pulses along edges (with bright additive glow)
    const pulseCount = 34;
    const pulseEdgeIdx = Array.from({ length: pulseCount }, (_, i) => (i * 3) % edgePairs.length);
    const pulseProgress = Array.from({ length: pulseCount }, (_, i) => (i / pulseCount) % 1);
    const pulseSpeeds = Array.from({ length: pulseCount }, (_, i) => 0.28 + (i % 5) * 0.08);
    const pulsePos = new Float32Array(pulseCount * 3);
    const pulseCol = new Float32Array(pulseCount * 3);
    for (let i = 0; i < pulseCount; i++) {
      const cHex = i % 6 === 0 ? 0xff5364 : i % 3 === 0 ? 0xc084fc : 0x00d5c0;
      _color.setHex(cHex);
      pulseCol[i * 3] = _color.r;
      pulseCol[i * 3 + 1] = _color.g;
      pulseCol[i * 3 + 2] = _color.b;
    }
    const pulseGeo = new THREE.BufferGeometry();
    pulseGeo.setAttribute('position', new THREE.BufferAttribute(pulsePos, 3));
    pulseGeo.setAttribute('color', new THREE.BufferAttribute(pulseCol, 3));
    const pulseMat = new THREE.PointsMaterial({
      size: 0.32,
      map: tealGlowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    rootGroup.add(new THREE.Points(pulseGeo, pulseMat));

    // Ambient orbital starfield dust
    const dustCount = 190;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      const rad = 5.5 + rand() * 9;
      const th = rand() * Math.PI * 2;
      const ph = (rand() - 0.5) * Math.PI * 0.9;
      dustPos[i * 3] = Math.cos(th) * Math.cos(ph) * rad;
      dustPos[i * 3 + 1] = Math.sin(ph) * rad * 0.65;
      dustPos[i * 3 + 2] = Math.sin(th) * Math.cos(ph) * rad;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.06,
      color: 0xa297cf,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    scene.add(new THREE.Points(dustGeo, dustMat));

    for (let i = 0; i < edgePairs.length; i++) {
      const [a, b] = edgePairs[i];
      const isAlert = nodeTypes[a] === 3 || nodeTypes[b] === 3;
      const isRisk = nodeTypes[a] === 2 || nodeTypes[b] === 2;
      _color.setHex(isAlert ? 0xff5364 : isRisk ? 0xf49a45 : i % 2 === 0 ? 0xa855f7 : 0x00d5c0);
      edgeColors[i * 6] = _color.r;
      edgeColors[i * 6 + 1] = _color.g;
      edgeColors[i * 6 + 2] = _color.b;
      edgeColors[i * 6 + 3] = _color.r * 0.65;
      edgeColors[i * 6 + 4] = _color.g * 0.65;
      edgeColors[i * 6 + 5] = _color.b * 0.65;
    }
    edgeGeo.attributes.color.needsUpdate = true;

    const updateFrameGeometry = (elapsed: number) => {
      for (let i = 0; i < nodeCount; i++) {
        const ang = nodeBaseAngles[i] + elapsed * nodeSpeeds[i];
        const rad = nodeRadii[i];
        const y = nodeElevations[i] + Math.sin(elapsed * 0.7 + i) * 0.18;
        nodePositions[i].set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
        _dummy.position.copy(nodePositions[i]);
        const scale = nodeTypes[i] === 3 ? 1.4 : nodeTypes[i] === 2 ? 1.18 : 0.85 + (i % 3) * 0.16;
        _dummy.scale.setScalar(scale);
        _dummy.updateMatrix();
        instancedNodes.setMatrixAt(i, _dummy.matrix);
      }
      instancedNodes.instanceMatrix.needsUpdate = true;

      const eArr = edgeGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < edgePairs.length; i++) {
        const [a, b] = edgePairs[i];
        const pa = nodePositions[a];
        const pb = nodePositions[b];
        eArr[i * 6] = pa.x;
        eArr[i * 6 + 1] = pa.y;
        eArr[i * 6 + 2] = pa.z;
        eArr[i * 6 + 3] = pb.x;
        eArr[i * 6 + 4] = pb.y;
        eArr[i * 6 + 5] = pb.z;
      }
      edgeGeo.attributes.position.needsUpdate = true;

      const pArr = pulseGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < pulseCount; i++) {
        const t = (pulseProgress[i] + elapsed * pulseSpeeds[i]) % 1;
        const [a, b] = edgePairs[pulseEdgeIdx[i]];
        _vecA.copy(nodePositions[a]);
        _vecB.copy(nodePositions[b]);
        _vecA.lerp(_vecB, t);
        pArr[i * 3] = _vecA.x;
        pArr[i * 3 + 1] = _vecA.y;
        pArr[i * 3 + 2] = _vecA.z;
      }
      pulseGeo.attributes.position.needsUpdate = true;

      coreGroup.rotation.y = elapsed * 0.25;
      coreGroup.rotation.x = Math.sin(elapsed * 0.2) * 0.16;
      emblemRingA.rotation.z = elapsed * 0.55;
      emblemRingB.rotation.z = -elapsed * 0.48;
      haloMatPurple.opacity = 0.62 + Math.sin(elapsed * 1.1) * 0.1;

      for (let i = 0; i < ringMeshes.length; i++) {
        ringMeshes[i].mesh.rotation.z = elapsed * ringMeshes[i].speed;
      }
    };

    const pointerTarget = { x: 0, y: 0 };
    const pointerCurrent = { x: 0, y: 0 };
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointerTarget.x = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 0.65;
      pointerTarget.y = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 0.4;
    };
    container.addEventListener('pointermove', onPointerMove, { passive: true });

    const onResize = () => {
      if (disposed) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 520;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      r.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallback(true);
    };
    r.domElement.addEventListener('webglcontextlost', onContextLost);

    if (!isSoftwareGl) r.compile(scene, camera);

    const startTime = performance.now();
    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = r.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const elapsed = reducedMotion ? 1.5 : (performance.now() - startTime) * 0.001;
      pointerCurrent.x += (pointerTarget.x - pointerCurrent.x) * 0.06;
      pointerCurrent.y += (pointerTarget.y - pointerCurrent.y) * 0.06;
      rootGroup.rotation.y = pointerCurrent.x * 0.95 + elapsed * 0.05;
      rootGroup.rotation.x = pointerCurrent.y * 0.65;
      innerMat.emissiveIntensity = 0.45 + Math.min(0.55, riskRatioRef.current * 1.15);
      updateFrameGeometry(elapsed);
      r.render(scene, camera);
      if (reducedMotion) return;
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      container.removeEventListener('pointermove', onPointerMove);
      r.domElement.removeEventListener('webglcontextlost', onContextLost);
      envTex.dispose();
      purpleGlowTex.dispose();
      tealGlowTex.dispose();
      haloMatPurple.dispose();
      haloMatTeal.dispose();
      innerGeo.dispose();
      innerMat.dispose();
      coreWireGeo.dispose();
      coreWireMat.dispose();
      emblemRingAGeo.dispose();
      emblemRingAMat.dispose();
      emblemRingBGeo.dispose();
      emblemRingBMat.dispose();
      beaconGeo.dispose();
      beaconMatTeal.dispose();
      beaconMatViolet.dispose();
      nucleusGeo.dispose();
      nucleusMat.dispose();
      ringGeos.forEach((g) => g.dispose());
      ringMats.forEach((m) => m.dispose());
      nodeGeo.dispose();
      nodeMat.dispose();
      edgeGeo.dispose();
      edgeMat.dispose();
      pulseGeo.dispose();
      pulseMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      r.dispose();
      if (r.domElement.parentNode === container) container.removeChild(r.domElement);
    };
  }, []);

  if (fallback) {
    return (
      <div className={`relative flex items-center justify-center overflow-hidden bg-[#090A12] ${className}`}>
        <svg viewBox="0 0 400 400" className="w-full max-w-md h-auto opacity-90" aria-hidden="true">
          <circle cx="200" cy="200" r="145" stroke="#A855F7" strokeOpacity="0.28" strokeWidth="1.4" strokeDasharray="5 6" fill="none" />
          <ellipse cx="200" cy="200" rx="160" ry="70" transform="rotate(-24 200 200)" stroke="#A855F7" strokeWidth="2" fill="none" />
          <ellipse cx="200" cy="200" rx="145" ry="62" transform="rotate(32 200 200)" stroke="#00D5C0" strokeWidth="1.6" fill="none" />
          <circle cx="200" cy="200" r="24" fill="#171526" stroke="#A855F7" strokeWidth="1.8" />
          <circle cx="200" cy="200" r="7" fill="#00D5C0" />
          <circle cx="315" cy="142" r="5" fill="#00D5C0" />
          <circle cx="88" cy="245" r="5" fill="#FF5364" />
        </svg>
      </div>
    );
  }

  return <div ref={mountRef} className={`w-full h-full ${className}`} aria-hidden="true" />;
}
