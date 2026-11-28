// The sky, the distant islets, the gravity wells and the crystal shards: the
// parts of the look that are not blocks. Everything here is geometry and
// canvas glow made at run time, so nothing is loaded from disk.

import { mulberry32 } from './noise.js';
import { glowSprite } from './textures.js';

// One palette per isle keeps the twist readable at a glance: the ground isle is
// teal, the sky isle is violet, and a shard's colour tells the player which side
// of the gravity line it belongs to.
export const ISLE_COLOR = {
  ground: 0x7df5d9,
  sky: 0xc7a8ff,
};

export const ISLE_GLOW = {
  ground: '#7df5d9',
  sky: '#b79bff',
};

// A big inverted sphere with a vertical gradient and one faint band of aurora.
// Cheaper and smoother than a skydome texture, and it costs no image bytes.
export function buildSky(THREE, scene, seed) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(0x0d0a20) },
      uMid: { value: new THREE.Color(0x1c2b4d) },
      uHorizon: { value: new THREE.Color(0x2f6f7e) },
      uLow: { value: new THREE.Color(0x070a14) },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uLow;
      varying vec3 vWorld;
      void main() {
        float h = normalize(vWorld).y;
        vec3 col = mix(uLow, uHorizon, smoothstep(-0.75, 0.03, h));
        col = mix(col, uMid, smoothstep(0.0, 0.4, h));
        col = mix(col, uTop, smoothstep(0.35, 1.0, h));
        float band = sin(vWorld.x * 0.012 + vWorld.z * 0.009) * 0.5 + 0.5;
        col += vec3(0.02, 0.05, 0.055) * smoothstep(0.55, 1.0, band) * smoothstep(0.05, 0.55, h);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(430, 28, 20), material);
  sky.frustumCulled = false;
  scene.add(sky);

  // Stars are sparse enough to read as a deep sky rather than confetti. They
  // crowd the upper hemisphere so the void below the isles stays dark.
  const rng = mulberry32(seed ^ 0xa17e);
  const count = 1100;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(1 - rng() * 1.35);
    const radius = 300 + rng() * 90;
    positions[i * 3] = Math.sin(phi) * Math.cos(theta) * radius;
    positions[i * 3 + 1] = Math.cos(phi) * radius * 0.9 + 40;
    positions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius;
    const warm = rng();
    tint.setHSL(warm < 0.18 ? 0.11 : 0.46 + rng() * 0.08, 0.55, 0.72 + rng() * 0.25);
    colors[i * 3] = tint.r;
    colors[i * 3 + 1] = tint.g;
    colors[i * 3 + 2] = tint.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial({
    size: 1.7, sizeAttenuation: true, vertexColors: true, transparent: true,
    opacity: 0.9, depthWrite: false, fog: false,
  }));
  scene.add(stars);

  // A cold sun far off to one side, with a wider halo behind it.
  const sunTex = glowSprite(THREE, '#9ff8ff');
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunTex, color: 0xd8fff8, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false,
  }));
  sun.position.set(230, 210, -280);
  sun.scale.set(150, 150, 1);
  scene.add(sun);

  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunTex, color: 0x6bd8dc, transparent: true, opacity: 0.45,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  halo.position.copy(sun.position);
  halo.scale.set(330, 330, 1);
  scene.add(halo);

  return { sky, stars, sun, halo };
}

// Distant floating islets give the void a sense of scale and a horizon. They are
// seeded, and the group turns almost imperceptibly, so the sky is alive without
// ever distracting from the play.
export function buildFarIsles(THREE, scene, seed) {
  const group = new THREE.Group();
  const rng = mulberry32(seed ^ 0x7151);
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x1b2338, flatShading: true });
  const capMat = new THREE.MeshLambertMaterial({ color: 0x27484a, flatShading: true });
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2 + rng() * 0.5;
    const radius = 130 + rng() * 90;
    const geo = new THREE.IcosahedronGeometry(10 + rng() * 18, 1);
    const rock = new THREE.Mesh(geo, rockMat);
    rock.position.set(Math.cos(angle) * radius, 10 + rng() * 110, Math.sin(angle) * radius);
    rock.scale.set(1.4, 0.55 + rng() * 0.4, 1.2);
    rock.rotation.y = rng() * Math.PI;
    group.add(rock);
    const cap = new THREE.Mesh(geo, capMat);
    cap.position.copy(rock.position);
    cap.position.y += 2 + rng() * 3;
    cap.scale.set(1.1, 0.16, 0.95);
    group.add(cap);
  }
  scene.add(group);
  return group;
}

// A shard: a stretched octahedron with a halo and three chips in orbit. The
// chips' phases live on the meshes so the loop can turn them each frame without
// rebuilding anything.
export function buildCrystal(THREE, spot) {
  const group = new THREE.Group();
  const color = ISLE_COLOR[spot.island] ?? ISLE_COLOR.ground;
  const coreMaterial = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.85 });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), coreMaterial);
  core.scale.set(1, 1.55, 1);
  group.add(core);

  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowSprite(THREE, ISLE_GLOW[spot.island] ?? ISLE_GLOW.ground),
    color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, opacity: 0.85,
  }));
  halo.scale.set(2.4, 2.4, 1);
  group.add(halo);

  const chipMaterial = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.6 });
  const chips = [];
  for (let i = 0; i < 3; i++) {
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), chipMaterial);
    shard.userData.phase = i * 2.1;
    shard.userData.baseY = (i - 1) * 0.22;
    shard.position.set(Math.cos(i * 2.1) * 0.62, (i - 1) * 0.22, Math.sin(i * 2.1) * 0.62);
    group.add(shard);
    chips.push(shard);
  }

  group.position.set(spot.x, spot.y, spot.z);
  group.userData.baseY = spot.y;
  group.userData.chips = chips;
  return group;
}

// A gravity well: two crossed rings, a core, four orbiting shards, a halo and a
// shaft of light. The shaft points the way the player will fall, so a well can
// be found from across the isle and read from a distance.
export function buildWell(THREE, spot) {
  const group = new THREE.Group();
  const color = spot.island === 'ground' ? 0x68ffe0 : 0xc2a2ff;
  const ringMat = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.9 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.07, 8, 28), ringMat);
  ring.position.y = 1.35;
  group.add(ring);

  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.045, 8, 24), ringMat);
  ring2.position.y = 1.35;
  ring2.rotation.x = Math.PI / 2;
  group.add(ring2);

  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.28, 0),
    new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: color, emissiveIntensity: 1.2 }),
  );
  core.position.y = 1.35;
  group.add(core);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const shard = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.7 }),
    );
    shard.position.set(Math.cos(a) * 1.35, 0.55, Math.sin(a) * 1.35);
    group.add(shard);
  }

  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowSprite(THREE, spot.island === 'ground' ? '#68ffe0' : '#c2a2ff'),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.7,
  }));
  halo.position.y = 1.35;
  halo.scale.set(4.2, 4.2, 1);
  group.add(halo);

  // The shaft marks the well from across the isle and points the way you will
  // fall when you step in: up from a ground well, down from a sky one. Finding a
  // way to flip gravity should never be a search problem.
  const shaftHeight = 34;
  const shaftDir = spot.island === 'ground' ? 1 : -1;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.4, 0.4, shaftHeight, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false,
    }),
  );
  beam.position.y = 1.35 + shaftDir * (shaftHeight / 2 - 0.6);
  group.add(beam);

  group.position.set(spot.x, spot.y, spot.z);

  // The pulse phase comes from the well's own position, not Math.random, so a
  // staged screenshot looks the same on every run and a re-capture is honest.
  const phase = (spot.x * 0.7 + spot.z * 1.3) % (Math.PI * 2);
  // A well that just fired cools down visibly before it can fire again. Without
  // that, a player who lands back on the same well cannot tell whether it is
  // ready or simply refused them.
  const setArmed = (on) => {
    ringMat.emissiveIntensity = on ? 0.9 : 0.22;
    core.material.emissiveIntensity = on ? 1.2 : 0.35;
    halo.material.opacity = on ? 0.7 : 0.24;
  };
  group.userData = { ring, ring2, core, halo, beam, phase, setArmed };
  setArmed(true);
  return group;
}

// Little cubes thrown out when a block breaks; they obey the current gravity,
// so breaking a block on the ceiling sends its debris upward.
export class Debris {
  constructor(THREE, scene, materials) {
    this.THREE = THREE;
    this.scene = scene;
    this.materials = materials;
    this.items = [];
    this.geo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  }

  burst(x, y, z, blockId, gravitySign) {
    const mat = this.materials[blockId] || this.materials[2];
    for (let i = 0; i < 7; i++) {
      const mesh = new this.THREE.Mesh(this.geo, mat);
      mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
      this.scene.add(mesh);
      this.items.push({
        mesh,
        vx: (Math.random() - 0.5) * 3.4,
        vy: (Math.random() - 0.2) * 3.4 + gravitySign * 1.2,
        vz: (Math.random() - 0.5) * 3.4,
        life: 0.7 + Math.random() * 0.4,
      });
    }
  }

  update(dt, gravitySign) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      it.vy += gravitySign * 18 * dt;
      it.mesh.position.x += it.vx * dt;
      it.mesh.position.y += it.vy * dt;
      it.mesh.position.z += it.vz * dt;
      // Small cubes tumbling fast read as dust; a slower spin keeps their size
      // legible against the block they came from.
      it.mesh.rotation.x += dt * 2.6;
      it.mesh.rotation.y += dt * 2.1;
      if (it.life <= 0) {
        this.scene.remove(it.mesh);
        this.items.splice(i, 1);
      }
    }
  }
}
