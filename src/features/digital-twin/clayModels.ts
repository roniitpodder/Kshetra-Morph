import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface ClayAssetRegistry {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  textures: THREE.Texture[];
  dispose: () => void;
}

export function createAssetRegistry(): ClayAssetRegistry {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  return {
    geometries,
    materials,
    textures,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

export function clayMat(
  reg: ClayAssetRegistry,
  params: THREE.MeshStandardMaterialParameters
): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    roughness: 0.76,
    metalness: 0.05,
    ...params,
  });
  reg.materials.push(m);
  return m;
}

export function trackGeo<T extends THREE.BufferGeometry>(reg: ClayAssetRegistry, geo: T): T {
  reg.geometries.push(geo);
  return geo;
}

export function createContactShadowTexture(reg: ClayAssetRegistry): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(3, 6, 14, 0.58)');
  grad.addColorStop(0.55, 'rgba(3, 6, 14, 0.25)');
  grad.addColorStop(1, 'rgba(3, 6, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  reg.textures.push(tex);
  return tex;
}

export function createStripedAwningTexture(
  reg: ClayAssetRegistry,
  colorA: string,
  colorB: string,
  anisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const stripes = 8;
  const stripeW = canvas.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
    ctx.fillRect(i * stripeW, 0, stripeW + 1, canvas.height);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(0, canvas.height - 14, canvas.width, 14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  reg.textures.push(tex);
  return tex;
}

export function createStageBackdropTexture(
  reg: ClayAssetRegistry,
  anisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  const bg = ctx.createLinearGradient(0, 0, 0, 192);
  bg.addColorStop(0, '#0C4A6E');
  bg.addColorStop(0.55, '#0369A1');
  bg.addColorStop(1, '#0F172A');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 192);

  // Stylized wave & festival horizon bars
  ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
  for (let i = 0; i < 32; i++) {
    const h = 26 + Math.sin(i * 0.45) * 22 + Math.cos(i * 0.9) * 14;
    ctx.fillRect(12 + i * 15.2, 168 - h, 10, h);
  }

  ctx.strokeStyle = '#7DD3FC';
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, 496, 176);

  ctx.fillStyle = '#E0F2FE';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('KSHETRA MAIN STAGE', 256, 72);
  ctx.fillStyle = '#38BDF8';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('MAIN PERFORMANCE PAVILION', 256, 104);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.x = -1;
  tex.offset.x = 1;
  tex.anisotropy = anisotropy;
  reg.textures.push(tex);
  return tex;
}

/**
 * Sculpted person-like clay body (torso, neck, two angled arms with hands, two separated legs, and rounded feet)
 * merged into a single BufferGeometry for 60fps instanced rendering.
 */
export function createClayTorsoGeometry(reg: ClayAssetRegistry): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const prep = (g: THREE.BufferGeometry) => {
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (nonIdx !== g) g.dispose();
    if (nonIdx.attributes.uv) nonIdx.deleteAttribute('uv');
    parts.push(nonIdx);
    return nonIdx;
  };

  // Torso (rounded shoulders & tapered waist)
  const torso = new THREE.CapsuleGeometry(0.155, 0.25, 6, 14);
  torso.scale(1.06, 1.0, 0.76);
  torso.translate(0, 0.56, 0);
  prep(torso);

  // Neat neck connecting to big sphere head
  const neck = new THREE.CylinderGeometry(0.068, 0.088, 0.14, 12);
  neck.translate(0, 0.78, 0);
  prep(neck);

  // Two slightly angled arms + rounded hands
  for (const side of [-1, 1] as const) {
    const arm = new THREE.CapsuleGeometry(0.05, 0.24, 5, 10);
    arm.rotateZ(side * 0.22);
    arm.rotateX(0.08);
    arm.translate(side * 0.22, 0.53, 0.015);
    prep(arm);

    const hand = new THREE.SphereGeometry(0.056, 8, 8);
    hand.translate(side * 0.26, 0.365, 0.032);
    prep(hand);
  }

  // Two separated legs + rounded feet pointing forward (+Z)
  for (const side of [-1, 1] as const) {
    const leg = new THREE.CapsuleGeometry(0.068, 0.23, 5, 10);
    leg.rotateZ(-side * 0.04);
    leg.translate(side * 0.095, 0.21, 0);
    prep(leg);

    const foot = new THREE.SphereGeometry(0.082, 10, 8);
    foot.scale(0.92, 0.58, 1.48);
    foot.translate(side * 0.1, 0.048, 0.048);
    prep(foot);
  }

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    return trackGeo(reg, new THREE.CapsuleGeometry(0.2, 0.55, 6, 12));
  }
  merged.computeVertexNormals();
  return trackGeo(reg, merged);
}

/**
 * Tapered warm brown clay tree trunk with subtle root flare at y = 0.
 */
export function createClayTrunkGeometry(reg: ClayAssetRegistry): THREE.LatheGeometry {
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.56, 0.0),
    new THREE.Vector2(0.42, 0.24),
    new THREE.Vector2(0.32, 0.65),
    new THREE.Vector2(0.27, 1.5),
    new THREE.Vector2(0.21, 2.35),
    new THREE.Vector2(0.08, 2.55),
    new THREE.Vector2(0.0, 2.56),
  ];
  const geo = new THREE.LatheGeometry(profile, 10);
  geo.computeVertexNormals();
  return trackGeo(reg, geo);
}

/**
 * Builds a pitched gable roof prism centered along X, base at y=0.
 */
function createPitchedRoofGeometry(
  reg: ClayAssetRegistry,
  width: number,
  height: number,
  depth: number
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-depth / 2, 0);
  shape.lineTo(depth / 2, 0);
  shape.lineTo(0, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  // Extrude runs along +Z; rotate so ridge runs along X
  geo.rotateY(Math.PI / 2);
  geo.translate(-width / 2, 0, 0);
  geo.computeVertexNormals();
  return trackGeo(reg, geo);
}

export interface CharacterFigureOptions {
  role: 'responder' | 'volunteer' | 'vendor';
  shadowTex: THREE.Texture;
  torsoGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  shadowGeo: THREE.BufferGeometry;
  skinHex?: string;
  scale?: number;
}

/**
 * Creates a distinct miniature clay person with role silhouette (helmet/visor/apron/vest + ring).
 */
export function createRoleClayFigure(
  reg: ClayAssetRegistry,
  opts: CharacterFigureOptions
): THREE.Group {
  const group = new THREE.Group();
  const scale = opts.scale ?? 1.18;

  const shadowMat = new THREE.MeshBasicMaterial({
    map: opts.shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.42,
  });
  reg.materials.push(shadowMat);
  const shadowDisc = new THREE.Mesh(opts.shadowGeo, shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.03;
  shadowDisc.scale.setScalar(0.75 * scale);
  group.add(shadowDisc);

  // Subtle glowing role ground ring
  const ringColor =
    opts.role === 'responder' ? '#22D3EE' : opts.role === 'volunteer' ? '#10B981' : '#F59E0B';
  const ringGeo = trackGeo(reg, new THREE.RingGeometry(0.46, 0.62, 24));
  const ringMat = new THREE.MeshBasicMaterial({
    color: ringColor,
    transparent: true,
    opacity: opts.role === 'vendor' ? 0.45 : 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  reg.materials.push(ringMat);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  ring.name = 'role-ring';
  group.add(ring);

  const bodyRig = new THREE.Group();
  bodyRig.name = 'body-rig';
  bodyRig.scale.setScalar(scale);

  // Torso material by role
  const torsoColor =
    opts.role === 'responder' ? '#06B6D4' : opts.role === 'volunteer' ? '#10B981' : '#F59E0B';
  const torsoMat = clayMat(reg, { color: torsoColor, roughness: 0.72, metalness: 0.06 });
  const torso = new THREE.Mesh(opts.torsoGeo, torsoMat);
  torso.castShadow = true;
  bodyRig.add(torso);

  // Role torso detail (high-vis chest stripe / volunteer collar / vendor apron bib)
  if (opts.role === 'responder') {
    const bandGeo = trackGeo(reg, new THREE.CylinderGeometry(0.17, 0.165, 0.12, 14));
    bandGeo.scale(1.08, 1.0, 0.8);
    const bandMat = clayMat(reg, {
      color: '#E0F2FE',
      emissive: '#22D3EE',
      emissiveIntensity: 0.28,
      roughness: 0.45,
    });
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.y = 0.55;
    bodyRig.add(band);
  } else if (opts.role === 'volunteer') {
    const collarGeo = trackGeo(reg, new THREE.CylinderGeometry(0.13, 0.175, 0.16, 12));
    collarGeo.scale(1.06, 1.0, 0.78);
    const collarMat = clayMat(reg, { color: '#ECFDF5', roughness: 0.75 });
    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.position.y = 0.66;
    bodyRig.add(collar);
  } else {
    // Vendor cream apron bib over amber body
    const apronGeo = trackGeo(reg, new THREE.BoxGeometry(0.24, 0.34, 0.09));
    const apronMat = clayMat(reg, { color: '#FEF3C7', roughness: 0.78 });
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.position.set(0, 0.49, 0.11);
    bodyRig.add(apron);
  }

  // Big smooth sphere clay head
  const skinMat = clayMat(reg, { color: opts.skinHex ?? '#E8B896', roughness: 0.75, metalness: 0.04 });
  const head = new THREE.Mesh(opts.headGeo, skinMat);
  head.position.y = 1.07;
  head.castShadow = true;
  bodyRig.add(head);

  // Role headgear sized cleanly for the larger sphere head (r = 0.275)
  if (opts.role === 'responder') {
    const helmetGeo = trackGeo(reg, new THREE.SphereGeometry(0.295, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55));
    const helmetMat = clayMat(reg, { color: '#F8FAFC', roughness: 0.55, metalness: 0.08 });
    const helmet = new THREE.Mesh(helmetGeo, helmetMat);
    helmet.position.y = 1.11;
    const visorGeo = trackGeo(reg, new THREE.BoxGeometry(0.32, 0.05, 0.16));
    const visorMat = clayMat(reg, { color: '#0891B2', roughness: 0.5 });
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, 1.12, 0.24);
    bodyRig.add(helmet, visor);
  } else if (opts.role === 'volunteer') {
    const capGeo = trackGeo(reg, new THREE.SphereGeometry(0.29, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5));
    const capMat = clayMat(reg, { color: '#059669', roughness: 0.72 });
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.y = 1.11;
    const peakGeo = trackGeo(reg, new THREE.BoxGeometry(0.28, 0.045, 0.15));
    const peak = new THREE.Mesh(peakGeo, capMat);
    peak.position.set(0, 1.12, 0.23);
    bodyRig.add(cap, peak);
  } else {
    // Vendor wide-brim sun hat
    const brimGeo = trackGeo(reg, new THREE.CylinderGeometry(0.43, 0.45, 0.045, 18));
    const hatMat = clayMat(reg, { color: '#FDE68A', roughness: 0.78 });
    const brim = new THREE.Mesh(brimGeo, hatMat);
    brim.position.y = 1.24;
    const crownGeo = trackGeo(reg, new THREE.CylinderGeometry(0.21, 0.26, 0.15, 16));
    const crown = new THREE.Mesh(crownGeo, clayMat(reg, { color: '#D97706', roughness: 0.75 }));
    crown.position.y = 1.32;
    bodyRig.add(brim, crown);
  }

  group.add(bodyRig);
  return group;
}

export interface VenueArchitectureRefs {
  gateABarrier: THREE.Group;
  vendorGroup: THREE.Group;
}

/**
 * Builds all stylized miniature clay architectural venue buildings, keeping exact zone coords.
 */
export function buildVenueArchitecture(
  reg: ClayAssetRegistry,
  scene: THREE.Scene,
  anisotropy: number,
  shadowTex: THREE.Texture,
  torsoGeo: THREE.BufferGeometry,
  headGeo: THREE.BufferGeometry,
  shadowGeo: THREE.BufferGeometry
): VenueArchitectureRefs {
  const stoneClay = clayMat(reg, { color: '#CBD5E1', roughness: 0.78, metalness: 0.04 });
  const darkSlateClay = clayMat(reg, { color: '#475569', roughness: 0.74, metalness: 0.08 });
  const creamClay = clayMat(reg, { color: '#F8FAFC', roughness: 0.7, metalness: 0.03 });
  const warmWoodClay = clayMat(reg, { color: '#B47B4C', roughness: 0.78, metalness: 0.03 });
  const charcoalClay = clayMat(reg, { color: '#334155', roughness: 0.68, metalness: 0.1 });
  const crimsonClay = clayMat(reg, { color: '#EF4444', roughness: 0.65, metalness: 0.05 });
  const emeraldClay = clayMat(reg, { color: '#10B981', roughness: 0.68, metalness: 0.05 });
  const cyanClay = clayMat(reg, { color: '#0EA5E9', roughness: 0.64, metalness: 0.06 });
  const amberClay = clayMat(reg, { color: '#F59E0B', roughness: 0.68, metalness: 0.05 });

  const addStructureShadow = (parent: THREE.Object3D, w: number, d: number, y = 0.02) => {
    const mat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.32,
    });
    reg.materials.push(mat);
    const mesh = new THREE.Mesh(trackGeo(reg, new THREE.PlaneGeometry(w, d)), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    parent.add(mesh);
  };

  // ---------------------------------------------------------------------------
  // 1. MAIN STAGE PAVILION (0, 0.25, -20)
  // ---------------------------------------------------------------------------
  const stageGroup = new THREE.Group();
  stageGroup.position.set(0, 0.25, -20);
  addStructureShadow(stageGroup, 26, 15);

  const stageLowerDeck = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(22, 0.65, 11.4)), stoneClay);
  stageLowerDeck.position.y = 0.325;
  stageLowerDeck.castShadow = true;
  stageLowerDeck.receiveShadow = true;
  stageGroup.add(stageLowerDeck);

  const stageUpperDeck = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(19.6, 0.65, 9.4)), warmWoodClay);
  stageUpperDeck.position.y = 0.95;
  stageUpperDeck.castShadow = true;
  stageUpperDeck.receiveShadow = true;
  stageGroup.add(stageUpperDeck);

  // Front three-step stairs
  for (let s = 0; s < 3; s++) {
    const step = new THREE.Mesh(
      trackGeo(reg, new THREE.BoxGeometry(12 - s * 0.6, 0.28, 1.0)),
      creamClay
    );
    step.position.set(0, 0.14 + s * 0.28, 6.2 - s * 0.75);
    stageGroup.add(step);
  }

  // Side acoustic speaker towers
  for (const sx of [-10.4, 10.4]) {
    const speakerPlinth = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(2.3, 0.9, 2.3)), stoneClay);
    speakerPlinth.position.set(sx, 0.45, 2.2);
    const speakerCab = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(1.9, 4.1, 1.9)), charcoalClay);
    speakerCab.position.set(sx, 2.95, 2.2);
    speakerCab.castShadow = true;
    stageGroup.add(speakerPlinth, speakerCab);

    for (const wy of [2.1, 3.3, 4.35]) {
      const coneRing = new THREE.Mesh(
        trackGeo(reg, new THREE.CylinderGeometry(0.54, 0.54, 0.16, 16)),
        cyanClay
      );
      coneRing.rotation.x = Math.PI / 2;
      coneRing.position.set(sx, wy, 3.18);
      const coneCore = new THREE.Mesh(
        trackGeo(reg, new THREE.CylinderGeometry(0.36, 0.36, 0.2, 16)),
        darkSlateClay
      );
      coneCore.rotation.x = Math.PI / 2;
      coneCore.position.set(sx, wy, 3.2);
      stageGroup.add(coneRing, coneCore);
    }
  }

  // 4 truss pillars & overhead truss roof frame
  for (const px of [-8.8, 8.8]) {
    for (const pz of [-3.9, 3.9]) {
      const pillar = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(0.3, 0.36, 7.2, 10)), charcoalClay);
      pillar.position.set(px, 4.6, pz);
      pillar.castShadow = true;
      stageGroup.add(pillar);
    }
  }

  const stageCanopy = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(20.6, 0.65, 10.4)), darkSlateClay);
  stageCanopy.position.set(0, 8.35, 0);
  stageCanopy.castShadow = true;
  const trussTrim = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(20.9, 0.22, 10.7)), cyanClay);
  trussTrim.position.set(0, 8.0, 0);
  stageGroup.add(stageCanopy, trussTrim);

  // Warm stage spotlights along front truss
  const spotHousingMat = charcoalClay;
  const spotLensMat = new THREE.MeshBasicMaterial({ color: '#FEF08A' });
  reg.materials.push(spotLensMat);
  for (const lx of [-6, -2, 2, 6]) {
    const can = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(0.24, 0.3, 0.6, 10)), spotHousingMat);
    can.position.set(lx, 7.65, 3.8);
    can.rotation.x = Math.PI / 5;
    const lens = new THREE.Mesh(trackGeo(reg, new THREE.CircleGeometry(0.24, 10)), spotLensMat);
    lens.position.set(lx, 7.42, 3.6);
    lens.rotation.x = Math.PI / 2 + Math.PI / 5;
    stageGroup.add(can, lens);
  }

  // Curved backdrop screen
  const backdropTex = createStageBackdropTexture(reg, anisotropy);
  const backdropMat = new THREE.MeshBasicMaterial({ map: backdropTex, side: THREE.DoubleSide });
  reg.materials.push(backdropMat);
  const curvedScreenGeo = trackGeo(
    reg,
    new THREE.CylinderGeometry(8.6, 8.6, 4.2, 24, 1, true, Math.PI * 0.72, Math.PI * 0.56)
  );
  const curvedScreen = new THREE.Mesh(curvedScreenGeo, backdropMat);
  curvedScreen.position.set(0, 4.35, 4.2);
  stageGroup.add(curvedScreen);
  scene.add(stageGroup);

  // ---------------------------------------------------------------------------
  // 2. GATE A (-24, 22) & GATE B (26, 22) ARCHED PORTALS
  // ---------------------------------------------------------------------------
  const buildGatePortal = (x: number, z: number, accentHex: string) => {
    const g = new THREE.Group();
    g.position.set(x, 0.25, z);
    addStructureShadow(g, 14.5, 6.2);

    const accentMat = clayMat(reg, { color: accentHex, roughness: 0.6, metalness: 0.1 });
    const glowCapMat = new THREE.MeshBasicMaterial({ color: accentHex });
    reg.materials.push(glowCapMat);

    // Entry plinth curb
    const curb = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(12.6, 0.16, 4.4)), stoneClay);
    curb.position.y = 0.08;
    curb.receiveShadow = true;
    g.add(curb);

    // Sculpted side gate piers with chamfered pedestals & caps
    for (const lx of [-5.2, 5.2]) {
      const base = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(1.7, 0.7, 2.0)), stoneClay);
      base.position.set(lx, 0.42, 0);
      const col = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(1.25, 4.3, 1.5)), creamClay);
      col.position.set(lx, 2.9, 0);
      col.castShadow = true;
      const cap = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(1.6, 0.45, 1.85)), accentMat);
      cap.position.set(lx, 5.15, 0);
      g.add(base, col, cap);
    }

    // Arch / overhead canopy roof (leaves y=6.2 clear for LED display)
    const beam = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(12.4, 0.65, 2.1)), darkSlateClay);
    beam.position.set(0, 5.35, 0);
    beam.castShadow = true;
    g.add(beam);

    // Soft-lit angled canopy slab positioned cleanly below the LED display at y=6.2
    const canopySlab = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(13.2, 0.38, 3.6)), accentMat);
    canopySlab.position.set(0, 5.05, 0);
    g.add(canopySlab);

    // Soft-lit under-canopy warm light strip
    const underLight = new THREE.Mesh(
      trackGeo(reg, new THREE.BoxGeometry(9.6, 0.12, 2.2)),
      new THREE.MeshBasicMaterial({ color: '#FEF3C7' })
    );
    underLight.position.set(0, 4.84, 0);
    reg.materials.push(underLight.material as THREE.Material);
    g.add(underLight);

    // Turnstile / bollard lanes
    for (const tx of [-3.1, -1.05, 1.05, 3.1]) {
      const turnstile = new THREE.Mesh(
        trackGeo(reg, new THREE.BoxGeometry(0.42, 0.98, 2.1)),
        creamClay
      );
      turnstile.position.set(tx, 0.56, 0);
      const dome = new THREE.Mesh(trackGeo(reg, new THREE.SphereGeometry(0.16, 10, 8)), glowCapMat);
      dome.position.set(tx, 1.12, 0.72);
      const domeBack = new THREE.Mesh(trackGeo(reg, new THREE.SphereGeometry(0.16, 10, 8)), glowCapMat);
      domeBack.position.set(tx, 1.12, -0.72);
      g.add(turnstile, dome, domeBack);
    }

    scene.add(g);
    return g;
  };
  const gateAGroup = buildGatePortal(-24, 22, '#0EA5E9');
  buildGatePortal(26, 22, '#10B981');

  // Red & white physical closing barrier arm for Entry Gate A (drops down when closed)
  const gateABarrier = new THREE.Group();
  gateABarrier.position.set(-24, 1.45, 22);
  const barrierTex = createStripedAwningTexture(reg, '#EF4444', '#FFFFFF', anisotropy);
  const barrierMat = clayMat(reg, { map: barrierTex, roughness: 0.55 });
  const barrierBar = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(10.6, 0.36, 0.36)), barrierMat);
  barrierBar.castShadow = true;
  const barrierSign = new THREE.Mesh(
    trackGeo(reg, new THREE.BoxGeometry(3.2, 0.9, 0.42)),
    crimsonClay
  );
  gateABarrier.add(barrierBar, barrierSign);
  gateABarrier.visible = false;
  scene.add(gateABarrier);
  void gateAGroup;

  // ---------------------------------------------------------------------------
  // 3. CENTRAL PLAZA FOUNTAIN & MONUMENT (0, 0.27, 6)
  // ---------------------------------------------------------------------------
  const plazaGroup = new THREE.Group();
  plazaGroup.position.set(0, 0.27, 6);

  // Concentric circular stepped base
  const stepOuter = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(5.6, 5.9, 0.24, 28)), stoneClay);
  stepOuter.position.y = 0.12;
  stepOuter.receiveShadow = true;
  const stepInner = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(4.4, 4.65, 0.26, 28)), creamClay);
  stepInner.position.y = 0.34;
  stepInner.receiveShadow = true;
  plazaGroup.add(stepOuter, stepInner);

  // Fountain basin rim & glowing water
  const basinRim = new THREE.Mesh(trackGeo(reg, new THREE.TorusGeometry(3.25, 0.28, 12, 28)), stoneClay);
  basinRim.rotation.x = Math.PI / 2;
  basinRim.position.y = 0.62;
  const waterDiscMat = new THREE.MeshStandardMaterial({
    color: '#38BDF8',
    emissive: '#0284C7',
    emissiveIntensity: 0.42,
    roughness: 0.18,
    metalness: 0.1,
    transparent: true,
    opacity: 0.85,
  });
  reg.materials.push(waterDiscMat);
  const waterDisc = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(3.12, 3.12, 0.18, 24)), waterDiscMat);
  waterDisc.position.y = 0.56;
  plazaGroup.add(basinRim, waterDisc);

  // Tiered clay fountain center & obelisk finial
  const tier1 = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(1.3, 1.55, 0.85, 16)), creamClay);
  tier1.position.y = 0.95;
  tier1.castShadow = true;
  const bowl = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(1.75, 0.95, 0.45, 16)), stoneClay);
  bowl.position.y = 1.55;
  const upperSpire = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(0.28, 0.62, 1.9, 12)), creamClay);
  upperSpire.position.y = 2.65;
  const finialMat = new THREE.MeshBasicMaterial({ color: '#38BDF8' });
  reg.materials.push(finialMat);
  const finial = new THREE.Mesh(trackGeo(reg, new THREE.OctahedronGeometry(0.42, 0)), finialMat);
  finial.position.y = 3.85;
  plazaGroup.add(tier1, bowl, upperSpire, finial);

  // 8 warm perimeter bollards around the plaza ring
  const bollardGlowMat = new THREE.MeshBasicMaterial({ color: '#FDE68A' });
  reg.materials.push(bollardGlowMat);
  for (let b = 0; b < 8; b++) {
    const ang = (b / 8) * Math.PI * 2 + Math.PI / 8;
    const bx = Math.cos(ang) * 6.5;
    const bz = Math.sin(ang) * 6.5;
    const post = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(0.15, 0.18, 0.85, 8)), charcoalClay);
    post.position.set(bx, 0.425, bz);
    const bulb = new THREE.Mesh(trackGeo(reg, new THREE.SphereGeometry(0.16, 8, 8)), bollardGlowMat);
    bulb.position.set(bx, 0.9, bz);
    plazaGroup.add(post, bulb);
  }
  scene.add(plazaGroup);

  // ---------------------------------------------------------------------------
  // 4. MEDICAL STATION (-26, 0.25, -18) — Pitched Tent + 3D Red Cross + Ambulance
  // ---------------------------------------------------------------------------
  const medGroup = new THREE.Group();
  medGroup.position.set(-26, 0.25, -18);
  addStructureShadow(medGroup, 13, 9.5);

  const medPad = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(10.8, 0.26, 8.2)), stoneClay);
  medPad.position.y = 0.13;
  medPad.receiveShadow = true;
  medGroup.add(medPad);

  // Crisp off-white medical pavilion body
  const medBody = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(6.4, 2.7, 5.2)), creamClay);
  medBody.position.set(-1.1, 1.55, 0);
  medBody.castShadow = true;
  medGroup.add(medBody);

  // Crimson pitched gable roof
  const roofGeo = createPitchedRoofGeometry(reg, 7.1, 1.85, 6.0);
  const medRoof = new THREE.Mesh(roofGeo, crimsonClay);
  medRoof.position.set(-1.1, 2.85, 0);
  medRoof.castShadow = true;
  medGroup.add(medRoof);

  // Raised 3D red cross emblem on roof ridge + front gable cross
  const crossEmblemMat = clayMat(reg, {
    color: '#EF4444',
    emissive: '#991B1B',
    emissiveIntensity: 0.22,
    roughness: 0.62,
  });
  const crossPedestal = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(1.1, 0.45, 0.8)), creamClay);
  crossPedestal.position.set(-1.1, 4.75, 0);
  const crossH = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(1.75, 0.48, 0.42)), crossEmblemMat);
  crossH.position.set(-1.1, 5.45, 0);
  const crossV = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(0.48, 1.75, 0.42)), crossEmblemMat);
  crossV.position.set(-1.1, 5.45, 0);
  const frontCrossH = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(1.3, 0.36, 0.22)), crossEmblemMat);
  frontCrossH.position.set(-1.1, 1.85, 2.68);
  const frontCrossV = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(0.36, 1.3, 0.22)), crossEmblemMat);
  frontCrossV.position.set(-1.1, 1.85, 2.68);
  medGroup.add(crossPedestal, crossH, crossV, frontCrossH, frontCrossV);

  // Parked miniature clay ambulance / medical cart beside pavilion
  const amb = new THREE.Group();
  amb.position.set(3.45, 0.26, 0.8);
  const ambChassis = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(2.1, 1.15, 3.4)), creamClay);
  ambChassis.position.y = 0.82;
  ambChassis.castShadow = true;
  const ambCab = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(1.95, 0.85, 1.15)), creamClay);
  ambCab.position.set(0, 0.68, 1.85);
  const ambWindshield = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(1.65, 0.45, 0.2)), cyanClay);
  ambWindshield.position.set(0, 0.84, 2.38);
  const ambStripe = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(2.16, 0.2, 3.44)), crimsonClay);
  ambStripe.position.y = 0.65;
  const ambBeacon = new THREE.Mesh(
    trackGeo(reg, new THREE.BoxGeometry(0.9, 0.2, 0.35)),
    new THREE.MeshBasicMaterial({ color: '#EF4444' })
  );
  ambBeacon.position.set(0, 1.48, 1.15);
  reg.materials.push(ambBeacon.material as THREE.Material);
  amb.add(ambChassis, ambCab, ambWindshield, ambStripe, ambBeacon);

  const wheelGeo = trackGeo(reg, new THREE.CylinderGeometry(0.3, 0.3, 0.24, 12));
  wheelGeo.rotateZ(Math.PI / 2);
  for (const wx of [-1.02, 1.02]) {
    for (const wz of [-1.0, 1.5]) {
      const wheel = new THREE.Mesh(wheelGeo, charcoalClay);
      wheel.position.set(wx, 0.3, wz);
      amb.add(wheel);
    }
  }
  medGroup.add(amb);
  scene.add(medGroup);

  // ---------------------------------------------------------------------------
  // 5. VENDOR & WATER DOCK (26, 0.25, -4) — Striped Canopies, Counters & Barrels
  // ---------------------------------------------------------------------------
  const vendorGroup = new THREE.Group();
  vendorGroup.position.set(26, 0.25, -4);
  addStructureShadow(vendorGroup, 13, 13);

  const dockDeck = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(11.6, 0.24, 12.2)), stoneClay);
  dockDeck.position.y = 0.12;
  dockDeck.receiveShadow = true;
  vendorGroup.add(dockDeck);

  const amberAwningMat = clayMat(reg, {
    map: createStripedAwningTexture(reg, '#F59E0B', '#FEF3C7', anisotropy),
    roughness: 0.72,
  });
  const waterAwningMat = clayMat(reg, {
    map: createStripedAwningTexture(reg, '#06B6D4', '#ECFEFF', anisotropy),
    roughness: 0.72,
  });

  const stallConfigs = [
    { z: -3.8, awningMat: amberAwningMat },
    { z: 0.0, awningMat: waterAwningMat },
    { z: 3.8, awningMat: amberAwningMat },
  ];

  for (const cfg of stallConfigs) {
    const booth = new THREE.Group();
    booth.position.set(0.6, 0.24, cfg.z);

    // Wooden counter table + back wall
    const counter = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(5.6, 1.05, 1.65)), warmWoodClay);
    counter.position.set(0, 0.525, 0);
    counter.castShadow = true;
    const tableTop = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(5.9, 0.16, 1.85)), creamClay);
    tableTop.position.set(0, 1.1, 0);
    booth.add(counter, tableTop);

    // 4 canopy poles
    for (const px of [-2.6, 2.6]) {
      for (const pz of [-0.7, 0.7]) {
        const pole = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(0.08, 0.08, 2.55, 8)), creamClay);
        pole.position.set(px, 1.28, pz);
        booth.add(pole);
      }
    }

    // Slanted striped awning roof
    const awning = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(6.4, 0.22, 2.8)), cfg.awningMat);
    awning.position.set(0, 2.58, 0);
    awning.rotation.x = 0.14;
    awning.castShadow = true;
    booth.add(awning);

    // Cute water dispenser barrels beside the stall
    for (const bx of [-3.5, -4.15]) {
      const barrel = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(0.28, 0.28, 0.85, 10)), cyanClay);
      barrel.position.set(bx, 0.425, 0.2);
      const lid = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(0.29, 0.29, 0.1, 10)), creamClay);
      lid.position.set(bx, 0.88, 0.2);
      booth.add(barrel, lid);
    }

    vendorGroup.add(booth);
  }
  scene.add(vendorGroup);

  // ---------------------------------------------------------------------------
  // 6. VOLUNTEER CONTROL POINT (-24, 0.25, 2) — Emerald Booth + Stationed Volunteers
  // ---------------------------------------------------------------------------
  const volGroup = new THREE.Group();
  volGroup.position.set(-24, 0.25, 2);
  addStructureShadow(volGroup, 9.5, 9.5);

  const volDeck = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(8.2, 0.24, 8.2)), stoneClay);
  volDeck.position.y = 0.12;
  volDeck.receiveShadow = true;
  const volBooth = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(4.6, 2.4, 4.0)), creamClay);
  volBooth.position.set(-0.6, 1.44, -0.4);
  volBooth.castShadow = true;
  const volRoof = new THREE.Mesh(createPitchedRoofGeometry(reg, 5.4, 1.35, 4.8), emeraldClay);
  volRoof.position.set(-0.6, 2.6, -0.4);
  volRoof.castShadow = true;
  const volCounter = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(4.4, 0.95, 0.9)), warmWoodClay);
  volCounter.position.set(-0.6, 0.7, 2.05);
  const volMast = new THREE.Mesh(trackGeo(reg, new THREE.CylinderGeometry(0.08, 0.12, 4.6, 8)), charcoalClay);
  volMast.position.set(1.5, 4.1, -1.7);
  const volBeacon = new THREE.Mesh(
    trackGeo(reg, new THREE.SphereGeometry(0.24, 10, 8)),
    new THREE.MeshBasicMaterial({ color: '#34D399' })
  );
  volBeacon.position.set(1.5, 6.45, -1.7);
  reg.materials.push(volBeacon.material as THREE.Material);
  volGroup.add(volDeck, volBooth, volRoof, volCounter, volMast, volBeacon);

  // Stationed miniature emerald-vest volunteers at Volunteer Control Point
  for (const [vx, vz, ry] of [
    [2.3, 1.6, -0.5],
    [-2.1, 2.8, 0.25],
  ] as const) {
    const volFig = createRoleClayFigure(reg, {
      role: 'volunteer',
      shadowTex,
      torsoGeo,
      headGeo,
      shadowGeo,
      skinHex: vx > 0 ? '#E8B896' : '#D2996E',
      scale: 1.05,
    });
    volFig.position.set(vx, 0.24, vz);
    volFig.rotation.y = ry;
    volGroup.add(volFig);
  }
  scene.add(volGroup);

  // ---------------------------------------------------------------------------
  // 7. WALKWAY STONE PLANTER BORDERS & CURBS
  // ---------------------------------------------------------------------------
  const curbSegments: [number, number, number, number, number][] = [
    // [x, z, width, depth, rotY]
    [-12.5, 15.2, 9.0, 0.65, 0.48],
    [12.5, 15.2, 9.0, 0.65, -0.48],
    [-4.8, -7.2, 0.65, 10.5, 0],
    [4.8, -7.2, 0.65, 10.5, 0],
    [14.2, 4.2, 7.2, 0.65, -0.34],
    [-14.2, 4.8, 7.2, 0.65, 0.22],
  ];
  for (const [cx, cz, cw, cd, cry] of curbSegments) {
    const curb = new THREE.Mesh(trackGeo(reg, new THREE.BoxGeometry(cw, 0.28, cd)), stoneClay);
    curb.position.set(cx, 0.36, cz);
    curb.rotation.y = cry;
    curb.receiveShadow = true;
    scene.add(curb);
  }

  return { gateABarrier, vendorGroup };
}

/**
 * Builds instanced multi-tiered clay trees (tapered trunks + 4 foliage puffs + contact shadows)
 * and decorative clay shrub clusters around perimeter & walkway planters.
 */
export function buildLandscaping(
  reg: ClayAssetRegistry,
  scene: THREE.Scene,
  shadowTex: THREE.Texture,
  shadowGeo: THREE.BufferGeometry
): void {
  const treePositions: [number, number][] = [];
  for (let i = -34; i <= 34; i += 8.5) {
    treePositions.push([i, -34], [i, 34]);
  }
  for (let j = -25; j <= 25; j += 10) {
    treePositions.push([-40, j], [40, j]);
  }
  // Extra decorative corner & courtyard grove trees outside geofence pads
  treePositions.push([-14, -27], [14, -27], [-32, 12], [35, 11]);

  const count = treePositions.length;
  const trunkGeo = createClayTrunkGeometry(reg);
  const trunkMat = clayMat(reg, { color: '#6B442A', roughness: 0.86, metalness: 0.02 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  trunks.castShadow = true;

  const puffGeo = trackGeo(reg, new THREE.IcosahedronGeometry(1.0, 2));
  const puffMat = clayMat(reg, { color: '#ffffff', roughness: 0.78, metalness: 0.03 });
  const puffCount = count * 4;
  const foliagePuffs = new THREE.InstancedMesh(puffGeo, puffMat, puffCount);
  foliagePuffs.castShadow = true;

  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.34,
  });
  reg.materials.push(shadowMat);
  const treeShadows = new THREE.InstancedMesh(shadowGeo, shadowMat, count);

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const foliagePalette = ['#3F7D58', '#2D6A4F', '#528F67', '#1E563B'];
  const puffOffsets: [number, number, number, number][] = [
    [-0.72, 2.55, 0.35, 1.12],
    [0.72, 2.65, -0.32, 1.08],
    [0.05, 2.8, -0.68, 1.02],
    [0.0, 3.45, 0.12, 1.24],
  ];

  treePositions.forEach(([tx, tz], idx) => {
    const s = 0.85 + ((idx * 17) % 10) * 0.03;
    const rotY = idx * 0.85;

    dummy.position.set(tx, 0.05, tz);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(tx, 0.03, tz);
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    dummy.scale.setScalar(2.6 * s);
    dummy.updateMatrix();
    treeShadows.setMatrixAt(idx, dummy.matrix);

    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    for (let p = 0; p < 4; p++) {
      const [ox, oy, oz, ps] = puffOffsets[p];
      const wx = tx + (ox * cos - oz * sin) * s;
      const wz = tz + (ox * sin + oz * cos) * s;
      dummy.position.set(wx, oy * s, wz);
      dummy.rotation.set(p * 0.4, rotY + p * 0.7, 0);
      dummy.scale.setScalar(ps * s);
      dummy.updateMatrix();
      const puffIdx = idx * 4 + p;
      foliagePuffs.setMatrixAt(puffIdx, dummy.matrix);
      col.set(foliagePalette[(idx + p) % foliagePalette.length]);
      foliagePuffs.setColorAt(puffIdx, col);
    }
  });

  trunks.instanceMatrix.needsUpdate = true;
  foliagePuffs.instanceMatrix.needsUpdate = true;
  if (foliagePuffs.instanceColor) foliagePuffs.instanceColor.needsUpdate = true;
  treeShadows.instanceMatrix.needsUpdate = true;
  trunks.computeBoundingSphere();
  foliagePuffs.computeBoundingSphere();
  treeShadows.computeBoundingSphere();
  scene.add(treeShadows, trunks, foliagePuffs);

  // Decorative shrub clusters along walkways & plaza corners
  const shrubCoords: [number, number][] = [
    [-16, 17.5],
    [-9.5, 13.5],
    [16, 17.5],
    [9.5, 13.5],
    [-5.4, -4.5],
    [-5.4, -9.5],
    [5.4, -4.5],
    [5.4, -9.5],
    [12.5, 5.2],
    [16.2, 3.6],
    [-12.5, 5.6],
    [-16.2, 4.2],
    [-31, -24],
    [31, -24],
    [-31, 27],
    [32, 27],
  ];
  const shrubPuffCount = shrubCoords.length * 2;
  const shrubs = new THREE.InstancedMesh(puffGeo, puffMat, shrubPuffCount);
  shrubCoords.forEach(([sx, sz], idx) => {
    for (let k = 0; k < 2; k++) {
      const shIdx = idx * 2 + k;
      const dx = k === 0 ? 0 : 0.45;
      const dz = k === 0 ? 0 : -0.25;
      const sc = k === 0 ? 0.56 : 0.42;
      dummy.position.set(sx + dx, 0.35 + sc * 0.45, sz + dz);
      dummy.rotation.set(0.2, idx + k, 0);
      dummy.scale.set(sc * 1.15, sc * 0.85, sc * 1.1);
      dummy.updateMatrix();
      shrubs.setMatrixAt(shIdx, dummy.matrix);
      col.set(k === 0 ? '#3F7D58' : '#589B6E');
      shrubs.setColorAt(shIdx, col);
    }
  });
  shrubs.instanceMatrix.needsUpdate = true;
  if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
  shrubs.computeBoundingSphere();
  scene.add(shrubs);
}
