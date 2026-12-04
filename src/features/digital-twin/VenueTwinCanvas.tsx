import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { classifyOccupancyBand, isZoneBlockedForCrowd } from '../../simulation/crowdEngine';
import { useKshetraStore, type CameraPreset } from '../../store/useKshetraStore';
import {
  buildLandscaping,
  buildVenueArchitecture,
  clayMat,
  createAssetRegistry,
  createClayTorsoGeometry,
  createContactShadowTexture,
  createRoleClayFigure,
  trackGeo,
} from './clayModels';
import { VenueMap2D } from './VenueMap2D';

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  isometric: { pos: [52, 52, 64], target: [-2, 0, 2] },
  reset: { pos: [52, 52, 64], target: [-2, 0, 2] },
  gate_a: { pos: [-38, 22, 40], target: [-22, 1, 20] },
  gate_b: { pos: [40, 22, 40], target: [24, 1, 20] },
  main_stage: { pos: [24, 24, 4], target: [0, 1, -18] },
  central_plaza: { pos: [24, 26, 30], target: [0, 1, 5] },
  top_down: { pos: [0, 72, 2], target: [0, 0, 0] },
  emergency_corridor: { pos: [-32, 20, 10], target: [-16, 1, -8] },
};

function createGroundGridTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#B8D4A8';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

function getToneAccentHex(tone: string): string {
  if (tone === 'cyan') return '#22D3EE';
  if (tone === 'amber') return '#F59E0B';
  if (tone === 'crimson') return '#EF4444';
  return '#10B981';
}

function drawLedCanvas(canvas: HTMLCanvasElement, label: string, message: string, tone: string) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#090F1E';
  ctx.fillRect(0, 0, w, h);

  const accent = getToneAccentHex(tone);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 7;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  // Header status strip
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fillRect(10, 10, w - 20, 34);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(28, 27, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = 'bold 19px Inter, sans-serif';
  ctx.fillText(label.toUpperCase(), 42, 34);

  // Crisp adaptive multi-line wrapped notice text (scales font cleanly from 23px down to 16px, up to 4 lines)
  ctx.fillStyle = '#F8FAFC';
  const maxLineWidth = w - 44;
  const words = message.split(/\s+/).filter(Boolean);
  let chosenFontSize = 22;
  let chosenLines: string[] = [];

  for (const fontSize of [22, 19, 17, 15]) {
    ctx.font = `bold ${fontSize}px Inter, sans-serif`;
    const wrapped: string[] = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxLineWidth) {
        current = candidate;
      } else {
        if (current) wrapped.push(current);
        current = word;
      }
    }
    if (current) wrapped.push(current);
    chosenFontSize = fontSize;
    chosenLines = wrapped;
    if (wrapped.length <= 4) break;
  }

  const maxLines = chosenLines.slice(0, 4);
  if (chosenLines.length > 4 && maxLines[3]) {
    maxLines[3] = maxLines[3].slice(0, Math.max(3, maxLines[3].length - 1)) + '…';
  }
  ctx.font = `bold ${chosenFontSize}px Inter, sans-serif`;
  const lineH = Math.round(chosenFontSize * 1.32);
  const blockH = maxLines.length * lineH;
  const startY = Math.max(72, Math.round(52 + (h - 60 - blockH) / 2 + chosenFontSize * 0.85));
  maxLines.forEach((ln, idx) => {
    ctx.fillText(ln, 22, startY + idx * lineH);
  });
}

function drawZoneLabelCanvas(
  canvas: HTMLCanvasElement,
  shortCode: string,
  pct: number,
  colorHex: string,
  closedGate = false,
  statusText?: string
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = closedGate ? 'rgba(127, 29, 29, 0.94)' : 'rgba(15, 23, 42, 0.9)';
  ctx.beginPath();
  ctx.roundRect(6, 6, canvas.width - 12, canvas.height - 12, 14);
  ctx.fill();

  ctx.strokeStyle = closedGate ? '#FCA5A5' : colorHex;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 21px Inter, sans-serif';
  ctx.fillText(shortCode, 18, 37);

  ctx.fillStyle = closedGate ? '#FECACA' : colorHex;
  ctx.font = 'bold 18px Inter, sans-serif';
  ctx.fillText(
    statusText ?? (closedGate ? 'CLOSED · NO ENTRY' : `${pct.toFixed(0)}% Full`),
    18,
    68
  );
}

function drawVolunteerTagCanvas(
  canvas: HTMLCanvasElement,
  shortName: string,
  statusText: string,
  accentHex: string
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(6, 24, 20, 0.92)';
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 16);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(24, h / 2, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ECFDF5';
  ctx.font = 'bold 22px Inter, sans-serif';
  ctx.fillText(`${shortName} — ${statusText}`, 40, 50);
}

export const VenueTwinCanvas: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  const graphicsQuality = useKshetraStore((s) => s.graphicsQuality);
  const cameraPreset = useKshetraStore((s) => s.cameraPreset);
  const cameraPresetNonce = useKshetraStore((s) => s.cameraPresetNonce);
  const reducedMotion = useKshetraStore((s) => s.reducedMotion);

  const cameraGoalRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS.isometric.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.isometric.target),
  });

  useEffect(() => {
    const preset = CAMERA_PRESETS[cameraPreset] ?? CAMERA_PRESETS.isometric;
    cameraGoalRef.current = {
      active: true,
      pos: new THREE.Vector3(...preset.pos),
      target: new THREE.Vector3(...preset.target),
    };
  }, [cameraPreset, cameraPresetNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || graphicsQuality === '2d') return;

    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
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

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl && graphicsQuality === 'high',
        alpha: false,
        preserveDrawingBuffer: isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(
      isSoftwareGl || graphicsQuality === 'low' ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    renderer.shadowMap.enabled = !isSoftwareGl && graphicsQuality === 'high';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#DCE8F5');
    scene.fog = new THREE.FogExp2('#DCE8F5', 0.0042);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      45,
      (container.clientWidth || 1280) / (container.clientHeight || 720),
      0.5,
      320
    );
    camera.position.set(...CAMERA_PRESETS.isometric.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2.15;
    controls.minDistance = 12;
    controls.maxDistance = 110;
    controls.target.set(...CAMERA_PRESETS.isometric.target);
    controls.addEventListener('start', () => {
      cameraGoalRef.current.active = false;
    });

    const hemiLight = new THREE.HemisphereLight('#F0F9FF', '#CBD5E1', 1.25);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF7ED', 1.85);
    keyLight.position.set(28, 48, 30);
    if (renderer.shadowMap.enabled) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -45;
      keyLight.shadow.camera.right = 45;
      keyLight.shadow.camera.top = 45;
      keyLight.shadow.camera.bottom = -45;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#BAE6FD', 0.55);
    rimLight.position.set(-34, 22, -32);
    scene.add(rimLight);

    const reg = createAssetRegistry();

    const groundTex = createGroundGridTexture();
    groundTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const groundMat = clayMat(reg, {
      color: '#ffffff',
      map: groundTex,
      roughness: 0.9,
      metalness: 0.02,
    });
    const ground = new THREE.Mesh(trackGeo(reg, new THREE.PlaneGeometry(240, 240)), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const campusMat = clayMat(reg, {
      color: '#E7E5DF',
      roughness: 0.85,
      metalness: 0.03,
    });
    const campusDeck = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(74, 0.25, 62)), campusMat);
    campusDeck.position.set(0, 0.125, 0);
    campusDeck.receiveShadow = true;
    scene.add(campusDeck);

    const steelMat = clayMat(reg, { color: '#475569', roughness: 0.55, metalness: 0.25 });

    const shadowTex = createContactShadowTexture(reg);
    const personShadowGeo = trackGeo(reg, new THREE.PlaneGeometry(1, 1));
    const personTorsoGeo = createClayTorsoGeometry(reg);
    const personHeadGeo = trackGeo(reg, new THREE.SphereGeometry(0.275, 16, 12));

    const { gateABarrier, vendorGroup } = buildVenueArchitecture(
      reg,
      scene,
      renderer.capabilities.getMaxAnisotropy(),
      shadowTex,
      personTorsoGeo,
      personHeadGeo,
      personShadowGeo
    );

    buildLandscaping(reg, scene, shadowTex, personShadowGeo);

    // 8. Large, Crisp Virtual 3D LED Display Boards with Glowing State Bezel
    const ledObjects = new Map<
      string,
      {
        group: THREE.Group;
        canvas: HTMLCanvasElement;
        tex: THREE.CanvasTexture;
        bezelMat: THREE.MeshStandardMaterial;
        lastMsg: string;
        lastTone: string;
      }
    >();
    const ledPositions: Record<string, [number, number, number, number]> = {
      'led-gate-a': [-24, 6.75, 22, 0],
      'led-plaza': [0, 6.3, 1.5, 0],
      'led-gate-b': [26, 6.75, 22, 0],
      'led-main-stage': [0, 8.2, -11.5, 0],
      'led-vendor-dock': [26, 5.7, -4, 0],
    };
    const boardGeo = trackGeo(reg, new THREE.BoxGeometry(9.4, 2.75, 0.42));
    const bezelGeo = trackGeo(reg, new THREE.BoxGeometry(9.8, 3.12, 0.28));

    for (const [ledId, [lx, ly, lz, ry]] of Object.entries(ledPositions)) {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 192;
      drawLedCanvas(canvas, ledId, 'WELCOME TO BHUBANESWAR SUMMIT 2026 — ALL GATES OPEN', 'emerald');
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      reg.textures.push(tex);

      const screenMat = new THREE.MeshBasicMaterial({ map: tex });
      reg.materials.push(screenMat);

      const bezelMat = new THREE.MeshStandardMaterial({
        color: '#10B981',
        emissive: '#10B981',
        emissiveIntensity: 0.48,
        roughness: 0.35,
      });
      reg.materials.push(bezelMat);

      const ledGroup = new THREE.Group();
      ledGroup.position.set(lx, ly, lz);
      ledGroup.rotation.y = ry;

      const bezel = new THREE.Mesh(bezelGeo, bezelMat);
      bezel.position.z = -0.1;

      const board = new THREE.Mesh(boardGeo, [
        steelMat,
        steelMat,
        steelMat,
        steelMat,
        screenMat,
        screenMat,
      ]);
      ledGroup.add(bezel, board);
      scene.add(ledGroup);

      ledObjects.set(ledId, { group: ledGroup, canvas, tex, bezelMat, lastMsg: '', lastTone: '' });
    }

    // 9. Interactive Zone Volumes, Density Pillars, Hazard Barrier Rings, and Zone Sprite Labels
    const interactables: THREE.Object3D[] = [];
    const coneGeo = trackGeo(reg, new THREE.ConeGeometry(0.32, 0.95, 10));
    const coneStripeGeo = trackGeo(reg, new THREE.CylinderGeometry(0.19, 0.24, 0.22, 10));
    const coneWhiteMat = clayMat(reg, { color: '#F8FAFC', roughness: 0.65 });
    const coneRedMat = clayMat(reg, {
      color: '#EF4444',
      emissive: '#991B1B',
      emissiveIntensity: 0.35,
      roughness: 0.5,
    });

    const zoneVisuals = new Map<
      string,
      {
        padMesh: THREE.Mesh;
        line: THREE.LineSegments;
        sprite: THREE.Sprite;
        padMat: THREE.MeshStandardMaterial;
        borderMat: THREE.LineBasicMaterial;
        pillar: THREE.Mesh;
        pillarMat: THREE.MeshStandardMaterial;
        hazardGroup: THREE.Group;
        hazardRingMat: THREE.MeshBasicMaterial;
        statusRing: THREE.Mesh;
        statusRingMat: THREE.MeshBasicMaterial;
        labelCanvas: HTMLCanvasElement;
        labelTex: THREE.CanvasTexture;
        lastLabelKey: string;
      }
    >();

    const initialWs = useKshetraStore.getState().getActiveWorkspace();
    for (const zone of initialWs.zones) {
      const padGeo = trackGeo(reg, new THREE.BoxGeometry(zone.size.width, 0.14, zone.size.depth));
      const padMat = new THREE.MeshStandardMaterial({
        color: zone.kind === 'corridor' ? '#10B981' : '#0EA5E9',
        transparent: true,
        opacity: 0.16,
        roughness: 0.4,
        metalness: 0.1,
      });
      reg.materials.push(padMat);
      const padMesh = new THREE.Mesh(padGeo, padMat);
      padMesh.position.set(zone.center.x, 0.33, zone.center.z);
      padMesh.userData = { interactType: 'zone', zoneId: zone.id };
      scene.add(padMesh);
      interactables.push(padMesh);

      const edges = trackGeo(reg, new THREE.EdgesGeometry(padGeo));
      const borderMat = new THREE.LineBasicMaterial({ color: '#0284C7', transparent: true, opacity: 0.65 });
      reg.materials.push(borderMat);
      const line = new THREE.LineSegments(edges, borderMat);
      line.position.copy(padMesh.position);
      scene.add(line);

      // Red Hazard Ring + 4 Warning Cones (visible when zone is incidentRestricted && !restrictionOverridden)
      const hazardGroup = new THREE.Group();
      hazardGroup.position.set(zone.center.x, 0.42, zone.center.z);
      const ringRadius = Math.max(3.6, Math.min(zone.size.width, zone.size.depth) * 0.46);
      const hazardRingGeo = trackGeo(reg, new THREE.RingGeometry(ringRadius - 0.55, ringRadius, 36));
      const hazardRingMat = new THREE.MeshBasicMaterial({
        color: '#EF4444',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      reg.materials.push(hazardRingMat);
      const hazardRing = new THREE.Mesh(hazardRingGeo, hazardRingMat);
      hazardRing.rotation.x = -Math.PI / 2;
      hazardGroup.add(hazardRing);

      const halfW = zone.size.width * 0.42;
      const halfD = zone.size.depth * 0.42;
      for (const [cx, cz] of [
        [-halfW, -halfD],
        [halfW, -halfD],
        [-halfW, halfD],
        [halfW, halfD],
      ] as const) {
        const cone = new THREE.Mesh(coneGeo, coneRedMat);
        cone.position.set(cx, 0.46, cz);
        const stripe = new THREE.Mesh(coneStripeGeo, coneWhiteMat);
        stripe.position.set(cx, 0.48, cz);
        hazardGroup.add(cone, stripe);
      }
      hazardGroup.visible = Boolean(zone.incidentRestricted && !zone.restrictionOverridden);
      scene.add(hazardGroup);

      // Amber upstream holding / Red exit congestion status ring
      const statusRingMat = new THREE.MeshBasicMaterial({
        color: '#F59E0B',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      reg.materials.push(statusRingMat);
      const statusRing = new THREE.Mesh(
        trackGeo(reg, new THREE.RingGeometry(ringRadius - 0.4, ringRadius + 0.12, 36)),
        statusRingMat
      );
      statusRing.rotation.x = -Math.PI / 2;
      statusRing.position.set(zone.center.x, 0.44, zone.center.z);
      statusRing.visible = false;
      scene.add(statusRing);

      // Volumetric Density Pillar
      const pillarMat = new THREE.MeshStandardMaterial({
        color: '#10B981',
        emissive: '#065F46',
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.52,
        roughness: 0.25,
      });
      reg.materials.push(pillarMat);
      const pillar = new THREE.Mesh(
        trackGeo(reg, new THREE.CylinderGeometry(0.9, 1.15, 1, 16)),
        pillarMat
      );
      pillar.position.set(zone.center.x + zone.size.width * 0.32, 0.85, zone.center.z - zone.size.depth * 0.32);
      scene.add(pillar);

      // Floating Zone Sprite Label (raised neatly above LED screens to prevent overlap)
      const labelCanvas = document.createElement('canvas');
      labelCanvas.width = 280;
      labelCanvas.height = 96;
      drawZoneLabelCanvas(
        labelCanvas,
        zone.shortCode,
        zone.occupancyPercentage,
        '#10B981',
        isZoneBlockedForCrowd(zone),
        zone.id === 'gate-b'
          ? `EXIT OPEN (${zone.occupancyPercentage.toFixed(1)}%)`
          : zone.occupancyPercentage >= 75
          ? `Too Full (${zone.occupancyPercentage.toFixed(0)}%)`
          : zone.occupancyPercentage >= 60
          ? `Crowded (${zone.occupancyPercentage.toFixed(0)}%)`
          : `Safe (${zone.occupancyPercentage.toFixed(0)}%)`
      );
      const labelTex = new THREE.CanvasTexture(labelCanvas);
      labelTex.colorSpace = THREE.SRGBColorSpace;
      reg.textures.push(labelTex);
      const spriteMat = new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false });
      reg.materials.push(spriteMat);
      const sprite = new THREE.Sprite(spriteMat);
      const spriteY =
        zone.id === 'main-stage'
          ? 12.2
          : zone.id === 'gate-a' || zone.id === 'gate-b'
          ? 10.6
          : zone.id === 'central-plaza'
          ? 6.3
          : zone.id === 'medical-station'
          ? 7.3
          : zone.id === 'vendor-dock'
          ? 8.85
          : 6.4;
      const spriteX = zone.id === 'central-plaza' ? zone.center.x - 8.2 : zone.center.x;
      const spriteZ = zone.id === 'central-plaza' ? zone.center.z + 6.8 : zone.center.z;
      sprite.position.set(spriteX, spriteY, spriteZ);
      sprite.scale.set(6.8, 2.35, 1);
      sprite.renderOrder = 10;
      scene.add(sprite);

      zoneVisuals.set(zone.id, {
        padMesh,
        line,
        sprite,
        padMat,
        borderMat,
        pillar,
        pillarMat,
        hazardGroup,
        hazardRingMat,
        statusRing,
        statusRingMat,
        labelCanvas,
        labelTex,
        lastLabelKey: '',
      });
    }

    // 10. Clean Pathways & Glowing Directional Floor Arrows
    const routeLineMap = new Map<
      string,
      { line: THREE.Line; mat: THREE.LineBasicMaterial; lastPtsKey: string }
    >();
    const zoneByIdInit = new Map(initialWs.zones.map((z) => [z.id, z]));
    for (const r of initialWs.routes) {
      const from = zoneByIdInit.get(r.fromZoneId);
      const to = zoneByIdInit.get(r.toZoneId);
      if (!from || !to) continue;
      const pts = [from.center, ...r.waypoints, to.center].map((p) => new THREE.Vector3(p.x, 0.42, p.z));
      const ptsKey = pts.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`).join('|');
      const geo = trackGeo(reg, new THREE.BufferGeometry().setFromPoints(pts));
      const mat = new THREE.LineBasicMaterial({
        color: r.category === 'emergency_only' ? '#059669' : r.category === 'service' ? '#D97706' : '#0284C7',
        transparent: true,
        opacity: r.category === 'emergency_only' ? 0.82 : 0.42,
      });
      reg.materials.push(mat);
      const line = new THREE.Line(geo, mat);
      scene.add(line);
      routeLineMap.set(r.id, { line, mat, lastPtsKey: ptsKey });
    }

    const chevronCount = 20;
    const chevronGeo = trackGeo(reg, new THREE.ConeGeometry(0.75, 1.55, 4));
    chevronGeo.rotateX(Math.PI / 2);
    const chevronMat = new THREE.MeshBasicMaterial({ color: '#06B6D4' });
    reg.materials.push(chevronMat);
    const chevronMesh = new THREE.InstancedMesh(chevronGeo, chevronMat, chevronCount);
    chevronMesh.frustumCulled = false;
    chevronMesh.visible = false;
    scene.add(chevronMesh);

    // 11. Instanced Stylized Clay Crowd Agents (up to 400)
    const MAX_AGENTS = 400;
    const agentShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.34,
    });
    reg.materials.push(agentShadowMat);
    const agentShadowInstanced = new THREE.InstancedMesh(personShadowGeo, agentShadowMat, MAX_AGENTS);
    agentShadowInstanced.frustumCulled = false;

    const agentTorsoMat = clayMat(reg, { color: '#ffffff', roughness: 0.75, metalness: 0.05 });
    const agentTorsoInstanced = new THREE.InstancedMesh(personTorsoGeo, agentTorsoMat, MAX_AGENTS);
    agentTorsoInstanced.frustumCulled = false;
    agentTorsoInstanced.castShadow = true;

    const agentHeadMat = clayMat(reg, { color: '#ffffff', roughness: 0.75, metalness: 0.04 });
    const agentHeadInstanced = new THREE.InstancedMesh(personHeadGeo, agentHeadMat, MAX_AGENTS);
    agentHeadInstanced.frustumCulled = false;
    agentHeadInstanced.castShadow = true;

    const clothingPalette = ['#64748B', '#2F9E95', '#D6C29F', '#D97757', '#7DA8D8', '#7C9885'];
    const skinPalette = ['#F5D0B5', '#E8B896', '#D2996E', '#A86E4B', '#7D4F35', '#F1C7A8'];
    const initColor = new THREE.Color();
    for (let i = 0; i < MAX_AGENTS; i++) {
      initColor.set(clothingPalette[(i * 7) % clothingPalette.length]);
      agentTorsoInstanced.setColorAt(i, initColor);
      initColor.set(skinPalette[(i * 5 + 2) % skinPalette.length]);
      agentHeadInstanced.setColorAt(i, initColor);
    }
    if (agentTorsoInstanced.instanceColor) agentTorsoInstanced.instanceColor.needsUpdate = true;
    if (agentHeadInstanced.instanceColor) agentHeadInstanced.instanceColor.needsUpdate = true;
    scene.add(agentShadowInstanced, agentTorsoInstanced, agentHeadInstanced);

    // 12. Emerald-Vested Field Volunteers with Overhead Status Tags & En-Route Walk Paths
    const responderVisuals = new Map<
      string,
      {
        fig: THREE.Group;
        tagCanvas: HTMLCanvasElement;
        tagTex: THREE.CanvasTexture;
        lastTagKey: string;
        walkLine: THREE.Line;
        walkAttr: THREE.BufferAttribute;
        lastPathKey: string;
      }
    >();
    const vendorMeshes = new Map<string, THREE.Group>();
    const incidentPinsGroup = new THREE.Group();
    scene.add(incidentPinsGroup);

    const hitGeo = trackGeo(reg, new THREE.CylinderGeometry(0.75, 0.75, 2.2, 8));
    const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    reg.materials.push(hitMat);
    const walkPathMat = new THREE.LineBasicMaterial({ color: '#10B981', transparent: true, opacity: 0.9 });
    reg.materials.push(walkPathMat);

    initialWs.responders.forEach((r, idx) => {
      const fig = createRoleClayFigure(reg, {
        role: 'volunteer',
        shadowTex,
        torsoGeo: personTorsoGeo,
        headGeo: personHeadGeo,
        shadowGeo: personShadowGeo,
        skinHex: skinPalette[(idx * 3 + 1) % skinPalette.length],
        scale: 1.32,
      });
      fig.position.set(r.position.x, 0.25, r.position.z);

      const shortName = r.name.split('(')[0].trim();
      const tagCanvas = document.createElement('canvas');
      tagCanvas.width = 360;
      tagCanvas.height = 76;
      drawVolunteerTagCanvas(tagCanvas, shortName, 'On Duty', '#10B981');
      const tagTex = new THREE.CanvasTexture(tagCanvas);
      tagTex.colorSpace = THREE.SRGBColorSpace;
      reg.textures.push(tagTex);
      const tagMat = new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthTest: false });
      reg.materials.push(tagMat);
      const tagSprite = new THREE.Sprite(tagMat);
      tagSprite.position.set(0, 2.85, 0);
      tagSprite.scale.set(5.4, 1.15, 1);
      tagSprite.renderOrder = 14;
      fig.add(tagSprite);

      const hitProxy = new THREE.Mesh(hitGeo, hitMat);
      hitProxy.position.y = 0.95;
      hitProxy.userData = { interactType: 'responder', responderId: r.id, zoneId: r.currentZoneId };
      fig.add(hitProxy);

      // Pre-allocated walk path line (up to 16 vertices)
      const pathArr = new Float32Array(16 * 3);
      const walkGeo = trackGeo(reg, new THREE.BufferGeometry());
      const walkAttr = new THREE.BufferAttribute(pathArr, 3);
      walkGeo.setAttribute('position', walkAttr);
      walkGeo.setDrawRange(0, 0);
      const walkLine = new THREE.Line(walkGeo, walkPathMat);
      walkLine.frustumCulled = false;
      walkLine.visible = false;
      scene.add(walkLine);

      scene.add(fig);
      responderVisuals.set(r.id, {
        fig,
        tagCanvas,
        tagTex,
        lastTagKey: '',
        walkLine,
        walkAttr,
        lastPathKey: '',
      });
      interactables.push(hitProxy);
    });

    initialWs.resources.forEach((v, idx) => {
      const fig = createRoleClayFigure(reg, {
        role: 'vendor',
        shadowTex,
        torsoGeo: personTorsoGeo,
        headGeo: personHeadGeo,
        shadowGeo: personShadowGeo,
        skinHex: skinPalette[(idx * 2 + 2) % skinPalette.length],
        scale: 1.2,
      });
      fig.position.set(v.position.x, 0.25, v.position.z);
      scene.add(fig);
      vendorMeshes.set(v.id, fig);
    });

    const pinGeo = trackGeo(reg, new THREE.ConeGeometry(0.95, 2.35, 12));
    pinGeo.rotateX(Math.PI);

    // Raycasting on clean click (dist < 6px)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const handlePointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length === 0) return;
      const hitData = hits[0].object.userData;
      const st = useKshetraStore.getState();
      if (hitData.interactType === 'zone' && hitData.zoneId) {
        st.setSelectedZoneId(hitData.zoneId);
        st.setRightHudOpen(true);
      } else if (hitData.interactType === 'incident' && hitData.incidentId) {
        st.setSelectedIncidentId(hitData.incidentId);
        st.setSelectedZoneId(hitData.zoneId);
        st.setLeftHudOpen(true);
      } else if (hitData.interactType === 'responder' && hitData.zoneId) {
        st.setSelectedZoneId(hitData.zoneId);
        st.setRightHudOpen(true);
      }
    };
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 1280;
      const h = container.clientHeight || 720;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Scratch math objects outside render loop
    const _dummy = new THREE.Object3D();
    const prevAgentPos = new Float32Array(MAX_AGENTS * 2).fill(NaN);
    const prevAgentSpeed = new Float32Array(MAX_AGENTS);
    const prevAgentYaw = new Float32Array(MAX_AGENTS);
    for (let i = 0; i < MAX_AGENTS; i++) {
      prevAgentYaw[i] = (i * 1.1) % (Math.PI * 2);
    }
    let frameId = 0;
    let rafId = 0;
    let cancelled = false;
    let frameCount = 0;
    let lastTime = performance.now();
    let lastIncidentHash = '';
    let chevronPhase = 0;

    function afterDraw(cb: () => void) {
      if (cancelled) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (cancelled) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(() => {
              if (!cancelled) rafId = requestAnimationFrame(cb);
            }, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(() => {
          if (!cancelled) rafId = requestAnimationFrame(cb);
        }, 80);
      }
    }

    const tick = () => {
      if (cancelled) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      const state = useKshetraStore.getState();
      const ws = state.getActiveWorkspace();

      if (cameraGoalRef.current.active) {
        const dampLambda = state.reducedMotion ? 30 : 6;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoalRef.current.pos.x, dampLambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoalRef.current.pos.y, dampLambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoalRef.current.pos.z, dampLambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraGoalRef.current.target.x, dampLambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraGoalRef.current.target.y, dampLambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraGoalRef.current.target.z, dampLambda, dt);
        if (camera.position.distanceTo(cameraGoalRef.current.pos) < 0.25) {
          cameraGoalRef.current.active = false;
        }
      }
      controls.update();

      // Sync Entry Gate A physical barrier (manual close, incident restriction, or auto-suspension) & Food & Water Stalls location
      const gateAZone = ws.zones.find((z) => z.id === 'gate-a');
      const gateBNow = ws.zones.find((z) => z.id === 'gate-b');
      gateABarrier.visible = Boolean(
        gateAZone && (isZoneBlockedForCrowd(gateAZone) || gateAZone.autoEntrySuspended)
      );

      const vendorZone = ws.zones.find((z) => z.id === 'vendor-dock');
      const targetVendorZ = vendorZone?.stallsRelocated ? 10 : -4;
      vendorGroup.position.z = THREE.MathUtils.damp(vendorGroup.position.z, targetVendorZ, 5, dt);

      const pulseFactor = state.reducedMotion ? 0.85 : 0.6 + 0.35 * Math.sin(now * 0.008);

      // Update zone visuals, hazard rings, status rings & density pillars
      for (const z of ws.zones) {
        const zv = zoneVisuals.get(z.id);
        if (!zv) continue;
        const band = classifyOccupancyBand(
          z.occupancyPercentage,
          ws.event.warningThresholdPct,
          ws.event.interventionThresholdPct
        );
        const isRestricted = Boolean(z.incidentRestricted && !z.restrictionOverridden);
        const isGateClosed = Boolean(z.isGate && isZoneBlockedForCrowd(z));
        const isBlocked = isRestricted || isGateClosed;
        const isGateAAutoSuspended = Boolean(z.id === 'gate-a' && z.autoEntrySuspended && z.gateOpen && !isBlocked);
        const isPlazaRegulated = Boolean(
          z.id === 'central-plaza' &&
            gateBNow &&
            (gateBNow.regulationStatus === 'metering' || gateBNow.regulationStatus === 'suspended')
        );
        const isGateBCongested = Boolean(
          z.id === 'gate-b' && (z.congestionRisk === 'high' || z.congestionRisk === 'critical')
        );

        const colorHex =
          z.kind === 'corridor'
            ? '#10B981'
            : z.id === 'gate-b'
            ? z.congestionRisk === 'critical'
              ? '#EF4444'
              : z.congestionRisk === 'high' || z.congestionRisk === 'elevated'
              ? '#F59E0B'
              : '#10B981'
            : isGateAAutoSuspended
            ? '#F59E0B'
            : band === 'intervention_review'
            ? '#EF4444'
            : band === 'warning'
            ? '#F59E0B'
            : '#10B981';

        const isSelected = state.selectedZoneId === z.id;

        zv.padMat.color.set(isBlocked ? '#EF4444' : colorHex);
        zv.padMat.opacity = isBlocked ? 0.28 : isSelected ? 0.3 : 0.13;
        zv.borderMat.color.set(isSelected ? '#0284C7' : isBlocked ? '#EF4444' : colorHex);

        // Smoothly follow dynamic zone center (e.g., relocated Food & Water Stalls)
        zv.padMesh.position.z = THREE.MathUtils.damp(zv.padMesh.position.z, z.center.z, 5, dt);
        zv.line.position.z = zv.padMesh.position.z;
        zv.sprite.position.z = zv.padMesh.position.z;
        zv.hazardGroup.position.z = zv.padMesh.position.z;
        zv.statusRing.position.z = zv.padMesh.position.z;
        zv.pillar.position.z = zv.padMesh.position.z - z.size.depth * 0.32;

        zv.hazardGroup.visible = isRestricted;
        if (isRestricted) {
          zv.hazardRingMat.opacity = pulseFactor;
        }

        const showStatusRing = !isRestricted && (isGateAAutoSuspended || isPlazaRegulated || isGateBCongested);
        zv.statusRing.visible = showStatusRing;
        if (showStatusRing) {
          zv.statusRingMat.color.set(isGateBCongested ? '#EF4444' : '#F59E0B');
          zv.statusRingMat.opacity = pulseFactor;
        }

        const targetH = Math.max(0.8, (z.occupancyPercentage / 100) * 6.5);
        zv.pillar.scale.y = THREE.MathUtils.damp(zv.pillar.scale.y, targetH, 5, dt);
        zv.pillar.position.y = 0.35 + zv.pillar.scale.y / 2;
        zv.pillarMat.color.set(isBlocked ? '#EF4444' : colorHex);
        zv.pillarMat.emissive.set(isBlocked ? '#7F1D1D' : colorHex);

        const isOverCapacity = z.occupancyPercentage > 100;
        const badgeStatus = isRestricted
          ? 'RESTRICTED · FIXING'
          : isGateClosed
          ? 'CLOSED · NO ENTRY'
          : isOverCapacity
          ? `OVER CAPACITY (${z.occupancyPercentage.toFixed(0)}%)`
          : isGateAAutoSuspended
          ? 'HOLD · ENTRY PAUSED'
          : z.id === 'gate-b'
          ? z.congestionRisk === 'critical'
            ? `CRITICAL EXIT (${z.occupancyPercentage.toFixed(1)}%)`
            : z.congestionRisk === 'high'
            ? `HIGH EXIT (${z.occupancyPercentage.toFixed(1)}%)`
            : z.congestionRisk === 'elevated'
            ? `ELEVATED (${z.occupancyPercentage.toFixed(1)}%)`
            : `EXIT OPEN (${z.occupancyPercentage.toFixed(1)}%)`
          : z.incidentRestricted && z.restrictionOverridden
          ? `CAUTION · OPEN (${z.occupancyPercentage.toFixed(0)}%)`
          : isPlazaRegulated
          ? `HOLD/METER (${z.occupancyPercentage.toFixed(0)}%)`
          : z.stageEvacuating
          ? `Moving Out (${z.occupancyPercentage.toFixed(0)}%)`
          : band === 'intervention_review'
          ? `Too Full (${z.occupancyPercentage.toFixed(0)}%)`
          : band === 'warning'
          ? `Crowded (${z.occupancyPercentage.toFixed(0)}%)`
          : `Safe (${z.occupancyPercentage.toFixed(0)}%)`;

        const labelKey = `${badgeStatus}-${colorHex}-${isBlocked}`;
        if (labelKey !== zv.lastLabelKey) {
          zv.lastLabelKey = labelKey;
          drawZoneLabelCanvas(
            zv.labelCanvas,
            z.shortCode,
            z.occupancyPercentage,
            colorHex,
            isBlocked,
            badgeStatus
          );
          zv.labelTex.needsUpdate = true;
        }
      }

      // Update route colors (blocked / closed gate vs open vs active evacuation)
      const zoneByIdNow = new Map(ws.zones.map((z) => [z.id, z]));
      const activeApprovedInterventions = ws.interventions.filter(
        (i) => i.status === 'approved' || i.status === 'modified'
      );
      const emergencyCorridorDiversionActive = activeApprovedInterventions.some(
        (i) => i.targetZoneId === 'emergency-corridor'
      );
      const activeRerouteZones = new Set(
        activeApprovedInterventions
          .filter((i) => i.targetZoneId !== 'emergency-corridor')
          .map((i) => i.zoneId)
      );
      const mainStageNow = zoneByIdNow.get('main-stage');
      const stageEvacActive = Boolean(mainStageNow?.stageEvacuating || activeRerouteZones.has('main-stage'));

      for (const r of ws.routes) {
        const rl = routeLineMap.get(r.id);
        if (!rl) continue;
        const fromZ = zoneByIdNow.get(r.fromZoneId);
        const toZ = zoneByIdNow.get(r.toZoneId);
        if (fromZ && toZ) {
          const pts = [fromZ.center, ...r.waypoints, toZ.center];
          const ptsKey = pts.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`).join('|');
          if (ptsKey !== rl.lastPtsKey) {
            rl.lastPtsKey = ptsKey;
            rl.line.geometry.setFromPoints(pts.map((p) => new THREE.Vector3(p.x, 0.42, p.z)));
            rl.line.geometry.computeBoundingSphere();
          }
        }
        const touchesBlockedGate = Boolean(
          (fromZ?.isGate && isZoneBlockedForCrowd(fromZ)) ||
            (toZ?.isGate && isZoneBlockedForCrowd(toZ))
        );
        const isEvacPath =
          stageEvacActive && (r.id === 'route-plaza-stage' || r.id === 'route-gateb-plaza');
        const isEmergencyOverflowPath =
          emergencyCorridorDiversionActive &&
          (r.id === 'route-emerg-corridor-stage' || r.id === 'route-emerg-corridor-plaza');

        if (r.status === 'blocked' || touchesBlockedGate) {
          rl.mat.color.set('#EF4444');
          rl.mat.opacity = 0.92;
        } else if (isEmergencyOverflowPath) {
          rl.mat.color.set('#F59E0B');
          rl.mat.opacity = 0.98;
        } else if (isEvacPath) {
          rl.mat.color.set('#06B6D4');
          rl.mat.opacity = 0.95;
        } else if (r.category === 'emergency_only') {
          rl.mat.color.set('#059669');
          rl.mat.opacity = 0.82;
        } else if (r.category === 'service') {
          rl.mat.color.set('#D97706');
          rl.mat.opacity = 0.35;
        } else {
          rl.mat.color.set('#0284C7');
          rl.mat.opacity = 0.38;
        }
      }

      // Glowing directional floor arrows light up on evacuation / reroute / exit metering / emergency corridor overflow
      const releaseScale = Math.max(0.28, (gateBNow?.upstreamReleaseRatePct ?? 100) / 100);
      const exitMeteringActive = Boolean(
        gateBNow && (gateBNow.regulationStatus === 'metering' || gateBNow.regulationStatus === 'suspended')
      );
      const hasApprovedReroute =
        stageEvacActive ||
        emergencyCorridorDiversionActive ||
        activeApprovedInterventions.length > 0 ||
        exitMeteringActive;
      chevronMesh.visible = hasApprovedReroute;
      if (hasApprovedReroute) {
        chevronMat.color.set(
          emergencyCorridorDiversionActive ? '#F59E0B' : releaseScale < 0.65 ? '#F59E0B' : '#10B981'
        );
        chevronPhase = (chevronPhase + dt * 0.55 * releaseScale) % 1;
        const tBase = chevronPhase;
        const evacPath: { x: number; z: number }[] = [
          { x: 0, z: -20 },
          { x: 0, z: -7 },
          { x: 0, z: 6 },
          { x: 14, z: 16 },
          { x: 26, z: 22 },
        ];
        const emergencyStagePath: { x: number; z: number }[] = [
          { x: 0, z: -20 },
          { x: -11, z: -17 },
          { x: -16, z: -8 },
        ];
        const emergencyPlazaPath: { x: number; z: number }[] = [
          { x: 0, z: 6 },
          { x: -10, z: 0 },
          { x: -16, z: -8 },
        ];
        const plazaExitPath: { x: number; z: number }[] = [
          { x: 0, z: 6 },
          { x: 14, z: 16 },
          { x: 26, z: 22 },
        ];
        const emergencyDivertFromStage = activeApprovedInterventions.some(
          (i) => i.zoneId === 'main-stage' && i.targetZoneId === 'emergency-corridor'
        );
        const isDualActive =
          emergencyCorridorDiversionActive &&
          (stageEvacActive || activeRerouteZones.has('central-plaza'));
        const emergencyPts = emergencyDivertFromStage ? emergencyStagePath : emergencyPlazaPath;
        const gateBPts = stageEvacActive ? evacPath : plazaExitPath;

        if (isDualActive) {
          const half = Math.floor(chevronCount / 2);
          // First half on Gate B evacuation path
          for (let i = 0; i < half; i++) {
            const t = (tBase + i / half) % 1;
            const segFloat = t * (gateBPts.length - 1);
            const idx = Math.min(gateBPts.length - 2, Math.floor(segFloat));
            const localT = segFloat - idx;
            const p0 = gateBPts[idx];
            const p1 = gateBPts[idx + 1];
            const x = THREE.MathUtils.lerp(p0.x, p1.x, localT);
            const z = THREE.MathUtils.lerp(p0.z, p1.z, localT);
            _dummy.position.set(x, 0.72, z);
            _dummy.lookAt(p1.x, 0.72, p1.z);
            _dummy.scale.setScalar(1);
            _dummy.updateMatrix();
            chevronMesh.setMatrixAt(i, _dummy.matrix);
          }
          // Second half on Emergency Corridor diversion path
          for (let i = half; i < chevronCount; i++) {
            const t = (tBase + (i - half) / (chevronCount - half)) % 1;
            const segFloat = t * (emergencyPts.length - 1);
            const idx = Math.min(emergencyPts.length - 2, Math.floor(segFloat));
            const localT = segFloat - idx;
            const p0 = emergencyPts[idx];
            const p1 = emergencyPts[idx + 1];
            const x = THREE.MathUtils.lerp(p0.x, p1.x, localT);
            const z = THREE.MathUtils.lerp(p0.z, p1.z, localT);
            _dummy.position.set(x, 0.72, z);
            _dummy.lookAt(p1.x, 0.72, p1.z);
            _dummy.scale.setScalar(1);
            _dummy.updateMatrix();
            chevronMesh.setMatrixAt(i, _dummy.matrix);
          }
        } else {
          const pts = emergencyCorridorDiversionActive ? emergencyPts : gateBPts;
          for (let i = 0; i < chevronCount; i++) {
            const t = (tBase + i / chevronCount) % 1;
            const segFloat = t * (pts.length - 1);
            const idx = Math.min(pts.length - 2, Math.floor(segFloat));
            const localT = segFloat - idx;
            const p0 = pts[idx];
            const p1 = pts[idx + 1];
            const x = THREE.MathUtils.lerp(p0.x, p1.x, localT);
            const z = THREE.MathUtils.lerp(p0.z, p1.z, localT);
            _dummy.position.set(x, 0.72, z);
            _dummy.lookAt(p1.x, 0.72, p1.z);
            _dummy.scale.setScalar(1);
            _dummy.updateMatrix();
            chevronMesh.setMatrixAt(i, _dummy.matrix);
          }
        }
        chevronMesh.instanceMatrix.needsUpdate = true;
      }

      // Update Virtual 3D LED Displays & pulsing alert glow
      for (const led of ws.ledDisplays) {
        const lo = ledObjects.get(led.id);
        if (!lo) continue;
        if (led.id === 'led-vendor-dock') {
          lo.group.position.z = vendorGroup.position.z;
        }
        if (lo.lastMsg !== led.message || lo.lastTone !== led.tone) {
          lo.lastMsg = led.message;
          lo.lastTone = led.tone;
          drawLedCanvas(lo.canvas, led.label, led.message, led.tone);
          lo.tex.needsUpdate = true;
          const accent = getToneAccentHex(led.tone);
          lo.bezelMat.color.set(accent);
          lo.bezelMat.emissive.set(accent);
        }
        lo.bezelMat.emissiveIntensity =
          led.isIncidentAlert && led.tone === 'crimson'
            ? 0.4 + 0.65 * Math.abs(Math.sin(now * 0.008))
            : 0.45;
      }

      // Update Instanced Stylized Clay Crowd Agents with walking bob & sway
      const agents = state.agents;
      const activeCount = Math.min(MAX_AGENTS, agents.length);
      agentShadowInstanced.visible = activeCount > 0;
      agentTorsoInstanced.visible = activeCount > 0;
      agentHeadInstanced.visible = activeCount > 0;
      agentShadowInstanced.count = activeCount;
      agentTorsoInstanced.count = activeCount;
      agentHeadInstanced.count = activeCount;

      for (let i = 0; i < activeCount; i++) {
        const a = agents[i];
        const px = prevAgentPos[i * 2];
        const pz = prevAgentPos[i * 2 + 1];
        if (!Number.isNaN(px) && dt > 0) {
          const dx = a.position.x - px;
          const dz = a.position.z - pz;
          const dist = Math.hypot(dx, dz);
          const instSpeed = dist / Math.max(dt, 0.016);
          prevAgentSpeed[i] = THREE.MathUtils.lerp(prevAgentSpeed[i], instSpeed, 0.35);
          if (dist > 0.004) {
            prevAgentYaw[i] = Math.atan2(dx, dz);
          }
        }
        prevAgentPos[i * 2] = a.position.x;
        prevAgentPos[i * 2 + 1] = a.position.z;

        const speed = prevAgentSpeed[i];
        const moving = !state.reducedMotion && speed > 0.08;
        const phase = now * 0.011 + i * 1.37;
        const bob = moving ? Math.abs(Math.sin(phase)) * 0.1 * Math.min(1.3, speed * 0.65) : 0;
        const sway = moving ? Math.sin(phase) * 0.08 : 0;
        const yaw = prevAgentYaw[i];

        _dummy.position.set(a.position.x, 0.285, a.position.z);
        _dummy.rotation.set(-Math.PI / 2, 0, 0);
        _dummy.scale.setScalar(0.72 - bob * 0.55);
        _dummy.updateMatrix();
        agentShadowInstanced.setMatrixAt(i, _dummy.matrix);

        _dummy.position.set(a.position.x, 0.27 + bob, a.position.z);
        _dummy.rotation.set(0, yaw, sway);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        agentTorsoInstanced.setMatrixAt(i, _dummy.matrix);

        _dummy.position.set(a.position.x, 0.27 + bob + 1.07, a.position.z);
        _dummy.rotation.set(0, yaw, sway * 0.45);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        agentHeadInstanced.setMatrixAt(i, _dummy.matrix);
      }
      agentShadowInstanced.instanceMatrix.needsUpdate = true;
      agentTorsoInstanced.instanceMatrix.needsUpdate = true;
      agentHeadInstanced.instanceMatrix.needsUpdate = true;

      // Update Emerald-Vested Volunteers, Overhead Tags & En-Route Paths
      ws.responders.forEach((r, idx) => {
        const rv = responderVisuals.get(r.id);
        if (!rv) return;
        const fig = rv.fig;
        const prevX = fig.position.x;
        const prevZ = fig.position.z;
        fig.position.x = THREE.MathUtils.damp(prevX, r.position.x, 6, dt);
        fig.position.z = THREE.MathUtils.damp(prevZ, r.position.z, 6, dt);
        const dx = fig.position.x - prevX;
        const dz = fig.position.z - prevZ;
        const moveDist = Math.hypot(dx, dz);
        const rig = fig.getObjectByName('body-rig');
        if (moveDist > 0.002) {
          fig.rotation.y = Math.atan2(dx, dz);
          if (rig && !state.reducedMotion) {
            const p = now * 0.015 + idx * 1.9;
            rig.position.y = Math.abs(Math.sin(p)) * 0.12;
            rig.rotation.z = Math.sin(p) * 0.07;
          }
        } else if (rig) {
          rig.position.y = 0;
          rig.rotation.z = 0;
        }

        const shortName = r.name.split('(')[0].trim();
        const statusText =
          r.availability === 'en_route'
            ? 'Walking'
            : r.availability === 'on_scene'
            ? 'Helping'
            : r.availability === 'assigned'
            ? 'Assigned'
            : r.availability === 'offline'
            ? 'Off Duty'
            : 'On Duty';
        const tagAccent =
          r.availability === 'en_route'
            ? '#22D3EE'
            : r.availability === 'on_scene'
            ? '#34D399'
            : r.availability === 'assigned'
            ? '#F59E0B'
            : r.availability === 'offline'
            ? '#94A3B8'
            : '#10B981';

        const tagKey = `${shortName}-${statusText}-${tagAccent}`;
        if (tagKey !== rv.lastTagKey) {
          rv.lastTagKey = tagKey;
          drawVolunteerTagCanvas(rv.tagCanvas, shortName, statusText, tagAccent);
          rv.tagTex.needsUpdate = true;
        }

        // Show emerald path line when volunteer is walking en_route
        if (r.availability === 'en_route' && r.targetPosition) {
          const pts = [r.position, ...(r.walkPath ?? [r.targetPosition])];
          const clampedCount = Math.min(16, pts.length);
          const pKey = `${clampedCount}:${r.targetIncidentId ?? ''}`;
          if (pKey !== rv.lastPathKey) {
            rv.lastPathKey = pKey;
            const arr = rv.walkAttr.array as Float32Array;
            for (let k = 0; k < clampedCount; k++) {
              arr[k * 3] = pts[k].x;
              arr[k * 3 + 1] = 0.62;
              arr[k * 3 + 2] = pts[k].z;
            }
            rv.walkAttr.needsUpdate = true;
            rv.walkLine.geometry.setDrawRange(0, clampedCount);
          } else {
            // Keep first vertex anchored smoothly to volunteer's current position
            const arr = rv.walkAttr.array as Float32Array;
            arr[0] = fig.position.x;
            arr[1] = 0.62;
            arr[2] = fig.position.z;
            rv.walkAttr.needsUpdate = true;
          }
          rv.walkLine.visible = true;
        } else {
          rv.walkLine.visible = false;
          rv.lastPathKey = '';
        }
      });

      ws.resources.forEach((v, idx) => {
        const fig = vendorMeshes.get(v.id);
        if (!fig) return;
        const destZone = v.targetZoneId ? ws.zones.find((z) => z.id === v.targetZoneId) : undefined;
        const tx = v.availability === 'dispatched' && destZone ? destZone.center.x : v.position.x;
        const tz = v.availability === 'dispatched' && destZone ? destZone.center.z : v.position.z;
        const prevX = fig.position.x;
        const prevZ = fig.position.z;
        fig.position.x = THREE.MathUtils.damp(prevX, tx, 2.5, dt);
        fig.position.z = THREE.MathUtils.damp(prevZ, tz, 2.5, dt);
        const dx = fig.position.x - prevX;
        const dz = fig.position.z - prevZ;
        const rig = fig.getObjectByName('body-rig');
        if (Math.hypot(dx, dz) > 0.002) {
          fig.rotation.y = Math.atan2(dx, dz);
          if (rig && !state.reducedMotion) {
            const p = now * 0.013 + idx * 2.3;
            rig.position.y = Math.abs(Math.sin(p)) * 0.09;
            rig.rotation.z = Math.sin(p) * 0.05;
          }
        } else if (rig) {
          rig.position.y = 0;
          rig.rotation.z = 0;
        }
      });

      // Sync incident pins when incident list changes (hide resolved pins so hazard clears visibly)
      const activeIncidents = ws.incidents.filter(
        (i) => i.status !== 'resolved' && i.status !== 'closed' && i.status !== 'cancelled'
      );
      const incHash = activeIncidents.map((i) => `${i.id}:${i.zoneId}:${i.status}:${i.severity}`).join('|');
      if (incHash !== lastIncidentHash) {
        lastIncidentHash = incHash;
        while (incidentPinsGroup.children.length > 0) {
          const child = incidentPinsGroup.children[0] as THREE.Mesh;
          const idx = interactables.indexOf(child);
          if (idx >= 0) interactables.splice(idx, 1);
          incidentPinsGroup.remove(child);
          if (child.material instanceof THREE.Material) {
            child.material.dispose();
          }
        }
        for (const inc of activeIncidents) {
          const pinMat = new THREE.MeshStandardMaterial({
            color: inc.severity === 'critical' ? '#EF4444' : '#F59E0B',
            emissive: inc.severity === 'critical' ? '#991B1B' : '#92400E',
            emissiveIntensity: 0.75,
            roughness: 0.25,
          });
          reg.materials.push(pinMat);
          const pin = new THREE.Mesh(pinGeo, pinMat);
          pin.position.set(inc.coordinates.x, 2.9, inc.coordinates.z);
          pin.userData = { interactType: 'incident', incidentId: inc.id, zoneId: inc.zoneId };
          incidentPinsGroup.add(pin);
          interactables.push(pin);
        }
      }

      renderer.render(scene, camera);
      frameCount++;
      container.dataset.frames = String(frameCount);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      renderer.dispose();
      groundTex.dispose();
      reg.dispose();
    };
  }, [graphicsQuality]);

  if (webglError || graphicsQuality === '2d') {
    return <VenueMap2D />;
  }

  return (
    <div
      ref={mountRef}
      data-testid="venue-3d-canvas"
      className="w-full h-full relative"
      aria-label="Interactive 3D Event Venue Digital Twin"
    />
  );
};
