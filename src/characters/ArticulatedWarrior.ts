import {
  AdditiveBlending,
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
} from 'three';

export type WarriorArchetype = 'guardian' | 'warden';
export type WarriorAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'turn'
  | 'stop'
  | 'return-to-idle'
  | 'light'
  | 'heavy'
  | 'block'
  | 'dodge';

interface LimbRefs {
  root: Group;
  hips: Group;
  spine: Group;
  chest: Group;
  head: Group;
  cape: Group;
  shoulderL: Group;
  elbowL: Group;
  shoulderR: Group;
  elbowR: Group;
  handR: Group;
  hipL: Group;
  kneeL: Group;
  ankleL: Group;
  hipR: Group;
  kneeR: Group;
  ankleR: Group;
  slashArc: Mesh;
  slashMat: MeshBasicMaterial;
  guardGlow: Mesh;
  guardMat: MeshBasicMaterial;
}

function createDetailedGreatsword(accentHex: string, goldHex: string, metalHex: string): Group {
  const g = new Group();
  g.name = 'detailed_greatsword';

  const steel = new MeshStandardMaterial({ color: metalHex, roughness: 0.22, metalness: 0.92 });
  const gold = new MeshStandardMaterial({ color: goldHex, roughness: 0.3, metalness: 0.88 });
  const leather = new MeshStandardMaterial({ color: '#3b2419', roughness: 0.82, metalness: 0.08 });
  const rune = new MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 1.35,
    roughness: 0.2,
    metalness: 0.4,
  });

  // Pommel & gem
  const pommel = new Mesh(new OctahedronGeometry(0.065, 0), gold);
  pommel.position.y = -0.22;
  const gem = new Mesh(new OctahedronGeometry(0.038, 0), rune);
  gem.position.y = -0.22;
  g.add(pommel, gem);

  // Wrapped leather grip
  const grip = new Mesh(new CylinderGeometry(0.032, 0.038, 0.36, 10), leather);
  grip.position.y = -0.02;
  g.add(grip);

  // Sculpted crossguard with flared quillons
  const guard = new Mesh(new BoxGeometry(0.46, 0.065, 0.09), gold);
  guard.position.y = 0.17;
  const quillonL = new Mesh(new ConeGeometry(0.045, 0.16, 6), gold);
  quillonL.position.set(-0.27, 0.2, 0);
  quillonL.rotation.z = 1.25;
  const quillonR = new Mesh(new ConeGeometry(0.045, 0.16, 6), gold);
  quillonR.position.set(0.27, 0.2, 0);
  quillonR.rotation.z = -1.25;
  g.add(guard, quillonL, quillonR);

  // Extruded beveled broadsword blade
  const bladeShape = new Shape();
  bladeShape.moveTo(-0.075, 0);
  bladeShape.lineTo(0.075, 0);
  bladeShape.lineTo(0.055, 1.22);
  bladeShape.lineTo(0, 1.48);
  bladeShape.lineTo(-0.055, 1.22);
  bladeShape.closePath();

  const bladeGeo = new ExtrudeGeometry(bladeShape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  bladeGeo.center();
  const blade = new Mesh(bladeGeo, steel);
  blade.position.y = 0.92;
  blade.castShadow = true;
  g.add(blade);

  // Glowing rune fuller channel along the center of the blade
  const fuller = new Mesh(new BoxGeometry(0.026, 1.02, 0.056), rune);
  fuller.position.y = 0.78;
  g.add(fuller);

  return g;
}

function createLeafBlade(accentHex: string, goldHex: string): Group {
  const g = new Group();
  g.name = 'detailed_elven_blade';

  const silver = new MeshStandardMaterial({ color: '#dde7f0', roughness: 0.18, metalness: 0.95 });
  const gold = new MeshStandardMaterial({ color: goldHex, roughness: 0.28, metalness: 0.9 });
  const gripMat = new MeshStandardMaterial({ color: '#2b4735', roughness: 0.75, metalness: 0.1 });
  const rune = new MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 1.2,
    roughness: 0.2,
    metalness: 0.35,
  });

  const pommel = new Mesh(new SphereGeometry(0.045, 8, 8), gold);
  pommel.position.y = -0.18;
  const grip = new Mesh(new CylinderGeometry(0.026, 0.032, 0.3, 10), gripMat);
  grip.position.y = -0.02;
  const guard = new Mesh(new TorusGeometry(0.11, 0.022, 6, 12, Math.PI), gold);
  guard.position.y = 0.14;
  guard.rotation.z = Math.PI;
  g.add(pommel, grip, guard);

  const leaf = new Shape();
  leaf.moveTo(-0.04, 0);
  leaf.quadraticCurveTo(0.085, 0.45, 0.06, 0.95);
  leaf.quadraticCurveTo(0.03, 1.2, 0, 1.36);
  leaf.quadraticCurveTo(-0.03, 1.2, -0.055, 0.95);
  leaf.quadraticCurveTo(-0.08, 0.45, -0.04, 0);

  const bladeGeo = new ExtrudeGeometry(leaf, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  bladeGeo.center();
  const blade = new Mesh(bladeGeo, silver);
  blade.position.y = 0.84;
  blade.castShadow = true;
  g.add(blade);

  const runeLine = new Mesh(new BoxGeometry(0.018, 0.86, 0.038), rune);
  runeLine.position.y = 0.72;
  g.add(runeLine);

  return g;
}

/**
 * Richly colored, fully articulated humanoid warrior rig with real moving
 * hips, knees, ankles, torso, head, shoulders, elbows, hands, flowing cape,
 * and detailed fantasy sword attached directly to the right hand.
 */
export class ArticulatedWarrior {
  readonly archetype: WarriorArchetype;
  readonly group = new Group();
  private readonly limbs: LimbRefs;

  constructor(archetype: WarriorArchetype) {
    this.archetype = archetype;
    this.group.name = `articulated-${archetype}`;
    this.limbs = this.buildRig();
    this.group.add(this.limbs.root);
  }

  private buildRig(): LimbRefs {
    const isGuardian = this.archetype === 'guardian';

    const primaryMat = new MeshStandardMaterial({
      color: isGuardian ? '#283344' : '#2f5a44',
      roughness: isGuardian ? 0.28 : 0.72,
      metalness: isGuardian ? 0.86 : 0.16,
    });
    const secondaryMat = new MeshStandardMaterial({
      color: isGuardian ? '#4d5d73' : '#6c4223',
      roughness: isGuardian ? 0.34 : 0.76,
      metalness: isGuardian ? 0.8 : 0.12,
    });
    const trimMat = new MeshStandardMaterial({
      color: isGuardian ? '#d4a652' : '#e0b357',
      roughness: 0.28,
      metalness: 0.9,
    });
    const capeMat = new MeshStandardMaterial({
      color: isGuardian ? '#7d1e24' : '#1e4a35',
      roughness: 0.88,
      metalness: 0.04,
      side: DoubleSide,
    });
    const bootMat = new MeshStandardMaterial({
      color: isGuardian ? '#1e2530' : '#4f3220',
      roughness: isGuardian ? 0.36 : 0.78,
      metalness: isGuardian ? 0.76 : 0.1,
    });
    const skinMat = new MeshStandardMaterial({
      color: isGuardian ? '#1a222d' : '#d9b59c',
      roughness: isGuardian ? 0.28 : 0.65,
      metalness: isGuardian ? 0.88 : 0.04,
    });
    const accentHex = isGuardian ? '#6be0ff' : '#ffd06b';
    const visorMat = new MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });

    const root = new Group();
    const hips = new Group();
    hips.position.y = 1.02;
    root.add(hips);

    // Pelvis & armored belt
    const pelvis = new Mesh(new BoxGeometry(0.46, 0.24, 0.28), primaryMat);
    pelvis.castShadow = true;
    const belt = new Mesh(new BoxGeometry(0.5, 0.09, 0.32), trimMat);
    belt.position.y = 0.08;
    const tasset = new Mesh(new BoxGeometry(0.32, 0.32, 0.05), capeMat);
    tasset.position.set(0, -0.14, 0.15);
    hips.add(pelvis, belt, tasset);

    // Spine & torso
    const spine = new Group();
    spine.position.y = 0.14;
    hips.add(spine);

    const waist = new Mesh(new CylinderGeometry(0.2, 0.22, 0.28, 10), secondaryMat);
    waist.position.y = 0.12;
    waist.castShadow = true;
    spine.add(waist);

    const chest = new Group();
    chest.position.y = 0.26;
    spine.add(chest);

    const cuirass = new Mesh(new BoxGeometry(isGuardian ? 0.56 : 0.48, 0.46, 0.32), primaryMat);
    cuirass.position.y = 0.22;
    cuirass.castShadow = true;
    const chestCrest = new Mesh(new BoxGeometry(0.18, 0.28, 0.06), trimMat);
    chestCrest.position.set(0, 0.24, 0.16);
    chest.add(cuirass, chestCrest);

    // Flowing articulated cape
    const cape = new Group();
    cape.position.set(0, 0.42, -0.17);
    const capeGeo = new PlaneGeometry(isGuardian ? 0.72 : 0.68, 1.38, 4, 6);
    capeGeo.translate(0, -0.69, 0);
    const capeMesh = new Mesh(capeGeo, capeMat);
    capeMesh.rotation.x = 0.14;
    capeMesh.castShadow = true;
    cape.add(capeMesh);
    chest.add(cape);

    // Head & helmet / circlet
    const head = new Group();
    head.position.set(0, 0.48, 0);
    chest.add(head);

    const neck = new Mesh(new CylinderGeometry(0.085, 0.1, 0.12, 8), skinMat);
    neck.position.y = 0.05;
    head.add(neck);

    const skull = new Mesh(new SphereGeometry(0.16, 12, 12), skinMat);
    skull.position.y = 0.22;
    skull.castShadow = true;
    head.add(skull);

    if (isGuardian) {
      const helm = new Mesh(new CylinderGeometry(0.165, 0.185, 0.34, 10), primaryMat);
      helm.position.y = 0.23;
      helm.castShadow = true;
      const crest = new Mesh(new BoxGeometry(0.05, 0.22, 0.36), trimMat);
      crest.position.set(0, 0.38, -0.02);
      const visor = new Mesh(new BoxGeometry(0.24, 0.045, 0.06), visorMat);
      visor.position.set(0, 0.24, 0.165);
      head.add(helm, crest, visor);
    } else {
      const circlet = new Mesh(new TorusGeometry(0.162, 0.018, 6, 16), trimMat);
      circlet.position.y = 0.28;
      circlet.rotation.x = Math.PI / 2 - 0.1;
      const hair = new Mesh(new BoxGeometry(0.28, 0.38, 0.14), new MeshStandardMaterial({ color: '#3b281c', roughness: 0.85 }));
      hair.position.set(0, 0.14, -0.11);
      head.add(circlet, hair);
    }

    // Left Arm (shoulder -> elbow -> hand)
    const shoulderL = new Group();
    shoulderL.position.set(isGuardian ? -0.36 : -0.32, 0.38, 0);
    chest.add(shoulderL);
    const pauldronL = new Mesh(new SphereGeometry(isGuardian ? 0.155 : 0.13, 10, 10), trimMat);
    pauldronL.scale.set(1.15, 0.78, 1.0);
    pauldronL.castShadow = true;
    const upperArmL = new Mesh(new CylinderGeometry(0.072, 0.062, 0.34, 8), secondaryMat);
    upperArmL.position.y = -0.18;
    upperArmL.castShadow = true;
    shoulderL.add(pauldronL, upperArmL);

    const elbowL = new Group();
    elbowL.position.y = -0.34;
    shoulderL.add(elbowL);
    const foreArmL = new Mesh(new CylinderGeometry(0.06, 0.05, 0.32, 8), primaryMat);
    foreArmL.position.y = -0.16;
    foreArmL.castShadow = true;
    const gloveL = new Mesh(new SphereGeometry(0.065, 8, 8), bootMat);
    gloveL.position.y = -0.32;
    elbowL.add(foreArmL, gloveL);

    // Right Arm (shoulder -> elbow -> hand -> detailed sword!)
    const shoulderR = new Group();
    shoulderR.position.set(isGuardian ? 0.36 : 0.32, 0.38, 0);
    chest.add(shoulderR);
    const pauldronR = new Mesh(new SphereGeometry(isGuardian ? 0.155 : 0.13, 10, 10), trimMat);
    pauldronR.scale.set(1.15, 0.78, 1.0);
    pauldronR.castShadow = true;
    const upperArmR = new Mesh(new CylinderGeometry(0.072, 0.062, 0.34, 8), secondaryMat);
    upperArmR.position.y = -0.18;
    upperArmR.castShadow = true;
    shoulderR.add(pauldronR, upperArmR);

    const elbowR = new Group();
    elbowR.position.y = -0.34;
    shoulderR.add(elbowR);
    const foreArmR = new Mesh(new CylinderGeometry(0.06, 0.05, 0.32, 8), primaryMat);
    foreArmR.position.y = -0.16;
    foreArmR.castShadow = true;
    elbowR.add(foreArmR);

    const handR = new Group();
    handR.position.y = -0.32;
    elbowR.add(handR);
    const gloveR = new Mesh(new SphereGeometry(0.065, 8, 8), bootMat);
    handR.add(gloveR);

    const weapon = isGuardian
      ? createDetailedGreatsword('#6be0ff', '#d4a652', '#c7d5e2')
      : createLeafBlade('#ffd06b', '#e0b357');
    weapon.position.set(0, -0.02, 0.04);
    weapon.rotation.x = Math.PI / 2 - 0.15;
    handR.add(weapon);

    // Legs (hip -> knee -> ankle)
    const buildLeg = (side: -1 | 1) => {
      const hip = new Group();
      hip.position.set(side * 0.145, -0.08, 0);
      hips.add(hip);
      const thigh = new Mesh(new CylinderGeometry(0.095, 0.076, 0.48, 8), secondaryMat);
      thigh.position.y = -0.24;
      thigh.castShadow = true;
      hip.add(thigh);

      const knee = new Group();
      knee.position.y = -0.48;
      hip.add(knee);
      const kneeCap = new Mesh(new SphereGeometry(0.078, 8, 8), trimMat);
      const shin = new Mesh(new CylinderGeometry(0.072, 0.058, 0.44, 8), primaryMat);
      shin.position.y = -0.22;
      shin.castShadow = true;
      knee.add(kneeCap, shin);

      const ankle = new Group();
      ankle.position.y = -0.44;
      knee.add(ankle);
      const boot = new Mesh(new BoxGeometry(0.14, 0.12, 0.28), bootMat);
      boot.position.set(0, -0.02, 0.06);
      boot.castShadow = true;
      ankle.add(boot);

      return { hip, knee, ankle };
    };

    const leftLeg = buildLeg(-1);
    const rightLeg = buildLeg(1);

    // Glowing slash arc VFX
    const slashMat = new MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });
    const slashArc = new Mesh(new TorusGeometry(1.45, 0.12, 6, 22, Math.PI * 0.85), slashMat);
    slashArc.rotation.x = Math.PI / 2;
    slashArc.position.set(0, 1.35, 0.5);
    slashArc.visible = false;
    root.add(slashArc);

    // Guard energy disc
    const guardMat = new MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });
    const guardGlow = new Mesh(new TorusGeometry(0.55, 0.06, 8, 24), guardMat);
    guardGlow.position.set(0, 1.35, 0.72);
    guardGlow.visible = false;
    root.add(guardGlow);

    return {
      root,
      hips,
      spine,
      chest,
      head,
      cape,
      shoulderL,
      elbowL,
      shoulderR,
      elbowR,
      handR,
      hipL: leftLeg.hip,
      kneeL: leftLeg.knee,
      ankleL: leftLeg.ankle,
      hipR: rightLeg.hip,
      kneeR: rightLeg.knee,
      ankleR: rightLeg.ankle,
      slashArc,
      slashMat,
      guardGlow,
      guardMat,
    };
  }

  /**
   * Drives every joint directly: alternating leg stride, knee bend, ankle lift,
   * arm counter-swing, torso twist, head tracking, cape sway, and attack arcs.
   */
  applyPose(state: WarriorAnimState, cyclePhase: number, time: number, actionT = 0): void {
    const l = this.limbs;
    const isG = this.archetype === 'guardian';
    const bias = isG ? 0 : 1.6;

    // Reset default pose cleanly before layering state animation
    l.hips.position.set(0, 1.02, 0);
    l.hips.rotation.set(0, 0, 0);
    l.spine.rotation.set(0, 0, 0);
    l.chest.rotation.set(0, 0, 0);
    l.head.rotation.set(0, 0, 0);
    l.shoulderL.rotation.set(0, 0, 0.14);
    l.elbowL.rotation.set(-0.28, 0, 0);
    l.shoulderR.rotation.set(-0.22, 0, -0.18);
    l.elbowR.rotation.set(-0.45, 0, 0);
    l.handR.rotation.set(0, 0, 0);
    l.hipL.rotation.set(0, 0, 0);
    l.kneeL.rotation.set(0, 0, 0);
    l.ankleL.rotation.set(0, 0, 0);
    l.hipR.rotation.set(0, 0, 0);
    l.kneeR.rotation.set(0, 0, 0);
    l.ankleR.rotation.set(0, 0, 0);
    l.cape.rotation.set(Math.sin(time * 2.1 + bias) * 0.08 + 0.1, 0, Math.sin(time * 1.4 + bias) * 0.05);
    l.slashArc.visible = false;
    l.guardGlow.visible = false;

    if (state === 'idle' || state === 'return-to-idle') {
      const b = Math.sin(time * (isG ? 1.9 : 2.5) + bias);
      l.hips.position.y = 1.02 + b * 0.025;
      l.hips.rotation.y = Math.sin(time * 0.7 + bias) * 0.08;
      l.chest.rotation.x = 0.04 + b * 0.03;
      l.head.rotation.y = Math.sin(time * 0.55 + bias) * 0.16;
      l.shoulderR.rotation.x = -0.35 + b * 0.06;
      l.elbowR.rotation.x = -0.62 + b * 0.05;
      l.shoulderL.rotation.x = -0.18 - b * 0.05;
      l.kneeL.rotation.x = 0.12;
      l.kneeR.rotation.x = 0.12;
      l.hipL.rotation.x = -0.06;
      l.hipR.rotation.x = -0.06;
    } else if (state === 'walk' || state === 'run') {
      const amp = state === 'run' ? 1.0 : 0.62;
      const s = Math.sin(cyclePhase);
      const c = Math.cos(cyclePhase);

      l.hips.position.y = 0.99 + Math.abs(c) * (state === 'run' ? 0.1 : 0.055);
      l.hips.rotation.y = s * 0.12 * amp;
      l.spine.rotation.x = state === 'run' ? 0.24 : 0.09;
      l.chest.rotation.y = -s * 0.22 * amp;
      l.cape.rotation.x = (state === 'run' ? 0.72 : 0.36) + Math.abs(s) * 0.14;

      // Alternating articulated legs (hip + knee bend + ankle flex)
      l.hipL.rotation.x = s * 0.72 * amp;
      l.kneeL.rotation.x = Math.max(0, -c) * 0.95 * amp + 0.12;
      l.ankleL.rotation.x = -s * 0.22 * amp;

      l.hipR.rotation.x = -s * 0.72 * amp;
      l.kneeR.rotation.x = Math.max(0, c) * 0.95 * amp + 0.12;
      l.ankleR.rotation.x = s * 0.22 * amp;

      // Counter-swinging arms
      l.shoulderL.rotation.x = -s * 0.62 * amp;
      l.elbowL.rotation.x = -0.55 - Math.max(0, s) * 0.45 * amp;

      l.shoulderR.rotation.x = s * 0.42 * amp - 0.35;
      l.elbowR.rotation.x = -0.68;
    } else if (state === 'turn' || state === 'stop') {
      l.hips.position.y = 0.96;
      l.hipL.rotation.x = -0.24;
      l.kneeL.rotation.x = 0.38;
      l.hipR.rotation.x = 0.18;
      l.kneeR.rotation.x = 0.22;
      l.spine.rotation.x = state === 'stop' ? -0.1 : 0.08;
      l.shoulderR.rotation.x = -0.5;
      l.elbowR.rotation.x = -0.8;
    } else if (state === 'light') {
      // Sweeping horizontal right-hand slash with body twist!
      const t = Math.min(1, Math.max(0, actionT));
      const swing = Math.sin(t * Math.PI);
      l.hips.position.y = 0.95;
      l.hips.rotation.y = (t - 0.5) * 1.1;
      l.chest.rotation.y = (t - 0.5) * 1.5;
      l.spine.rotation.x = 0.16 * swing;
      l.hipL.rotation.x = -0.35 * swing;
      l.kneeL.rotation.x = 0.42 * swing;
      l.hipR.rotation.x = 0.25 * swing;
      l.shoulderR.rotation.set(-1.15, -1.2 + t * 2.5, -0.4);
      l.elbowR.rotation.x = -0.3;
      l.handR.rotation.x = 0.45;
      l.cape.rotation.x = 0.55 * swing + 0.15;
      if (t > 0.2 && t < 0.85) {
        l.slashArc.visible = true;
        l.slashArc.rotation.y = -0.9 + t * 2.4;
        l.slashMat.opacity = Math.sin(((t - 0.2) / 0.65) * Math.PI) * 0.9;
      }
    } else if (state === 'heavy') {
      // Dramatic overhead raise -> crushing slam cleave!
      const t = Math.min(1, Math.max(0, actionT));
      if (t < 0.38) {
        const w = t / 0.38;
        l.spine.rotation.x = -0.22 * w;
        l.shoulderR.rotation.set(-2.55 * w, 0.25, -0.15);
        l.shoulderL.rotation.set(-1.9 * w, -0.3, 0.25);
        l.elbowR.rotation.x = -0.35;
        l.hips.position.y = 1.04 + 0.05 * w;
      } else {
        const k = (t - 0.38) / 0.62;
        const slam = Math.sin(k * Math.PI);
        l.spine.rotation.x = 0.42 * slam;
        l.hips.position.y = 0.92;
        l.hipL.rotation.x = -0.45 * slam;
        l.kneeL.rotation.x = 0.55 * slam;
        l.shoulderR.rotation.set(-2.55 + k * 3.1, 0, -0.15);
        l.shoulderL.rotation.set(-1.9 + k * 2.2, 0, 0.25);
        l.cape.rotation.x = 0.75 * slam + 0.15;
        l.slashArc.visible = true;
        l.slashArc.scale.setScalar(1.35);
        l.slashArc.rotation.z = Math.PI / 2;
        l.slashArc.rotation.y = -0.6 + k * 1.4;
        l.slashMat.opacity = slam * 0.95;
      }
    } else if (state === 'block') {
      l.hips.position.y = 0.93;
      l.hipL.rotation.x = -0.32;
      l.kneeL.rotation.x = 0.44;
      l.hipR.rotation.x = 0.22;
      l.kneeR.rotation.x = 0.28;
      l.shoulderR.rotation.set(-1.1, -0.55, -0.3);
      l.elbowR.rotation.x = -1.2;
      l.shoulderL.rotation.set(-0.9, 0.5, 0.2);
      l.elbowL.rotation.x = -1.0;
      l.guardGlow.visible = true;
      l.guardMat.opacity = 0.55 + Math.sin(time * 8) * 0.12;
    } else if (state === 'dodge') {
      const t = Math.min(1, Math.max(0, actionT));
      l.hips.position.y = 0.78 + Math.sin(t * Math.PI) * 0.35;
      l.root.rotation.z = t * Math.PI * 2;
      l.kneeL.rotation.x = 1.1;
      l.kneeR.rotation.x = 1.1;
      l.hipL.rotation.x = -0.8;
      l.hipR.rotation.x = -0.8;
    }
    if (state !== 'dodge') l.root.rotation.z = 0;
  }
}
