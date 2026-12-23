/**
 * Building blocks of the Lunar New Year scene:
 *  - the sky (night while the firecrackers burn, then the cream → orange-red poster gradient)
 *  - the string of firecrackers, whose last cracker falls down and becomes the firework tube
 *  - the firework itself: paper-cut icons, "贺新年" brush calligraphy, streaks, embers, confetti
 *  - the writing brush cursor (brush, ink stroke, circle around the locked item, burst)
 *
 * Pure three.js, no app state: FestiveScene.js wires these together.
 * Colours in the custom shaders are plain sRGB values written straight to the screen (there is no
 * post-processing), so the sky matches the CSS colours exactly.
 */
import * as THREE from 'three';
import { iconAtlas, ICONS, ATLAS_GRID, BRUSH, brushFontReady } from '../festive/icons.js';

const { clamp, lerp } = THREE.MathUtils;
const ADD = THREE.AdditiveBlending;
const NORMAL = THREE.NormalBlending;
const smooth = (x) => x * x * (3 - 2 * x);
const span = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** Hex → raw sRGB components (no conversion to linear), for the custom shaders. */
const raw = (hex) => new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);

/** The bouquet of icons + polaroids above the tube (world units). */
export const BOUQUET = { bottom: -1.7, height: 6.8, radius: 3.15 };
/** The firework tube standing at the foot. */
export const TUBE = { radius: 0.6, height: 2.1, y: -4.1 };
const MOUTH_Y = TUBE.y + TUBE.height / 2;
const UPRIGHT = new THREE.Quaternion();
/** Where everything shoots out of. */
export const MOUTH = new THREE.Vector3(0, MOUTH_Y, 0);
/** The calligraphy: centre height and half size. */
export const TEXT = { y: 2.05, halfW: 0.72, halfH: 2.15 };

/** Intro timeline in seconds. */
export const TIMELINE = {
  pops: 0.7,     // the first firecracker goes off
  popsEnd: 3.3,  // only the last one is left
  fall: 3.3,     // … and the last bang knocks it off at once
  land: 4.15,    // it lands as the firework tube
  launch: 4.9,   // boom
  end: 8.75,     // everything is in place, the visitor can interact
};

/** Budgets per quality level. */
export function sceneCounts(level) {
  if (level === 'low') return { icons: 76, confetti: 70, embers: 40, atlas: 128, shreds: 220 };
  if (level === 'mobile') return { icons: 92, confetti: 90, embers: 60, atlas: 192, shreds: 320 };
  return { icons: 140, confetti: 170, embers: 90, atlas: 256, shreds: 520 };
}

/** Point in the bouquet: h 0 (foot) … 1 (top), angle in radians, k 0 (axis) … 1 (surface). */
export function bouquetPoint(h, angle, k = 1, out = new THREE.Vector3()) {
  const r = BOUQUET.radius * Math.pow(Math.sin(Math.PI * clamp(0.07 + Math.pow(h, 0.92) * 0.87, 0, 1)), 0.75) * k;
  return out.set(Math.cos(angle) * r, BOUQUET.bottom + h * BOUQUET.height, Math.sin(angle) * r);
}

/* ================================================================ textures */
function canvasTexture(draw, w = 128, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Soft round glow (white; tint it with the material colour). */
function glowTexture() {
  return canvasTexture((g, S) => {
    const r = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.18, 'rgba(255,255,255,0.75)');
    r.addColorStop(0.5, 'rgba(255,255,255,0.18)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, S, S);
  });
}

/** A spark: thin rays with little tips around a hot core. */
function sparkTexture(rays = 14) {
  return canvasTexture((g, S) => {
    g.translate(S / 2, S / 2);
    g.strokeStyle = g.fillStyle = '#fff';
    g.lineCap = 'round';
    for (let i = 0; i < rays; i++) {
      const len = S * (i % 2 ? 0.3 : 0.44);
      g.save();
      g.rotate((i / rays) * Math.PI * 2);
      g.lineWidth = S * 0.016;
      g.beginPath();
      g.moveTo(S * 0.1, 0);
      g.lineTo(len, 0);
      g.stroke();
      g.beginPath();
      g.arc(len, 0, S * 0.018, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    g.beginPath();
    g.arc(0, 0, S * 0.075, 0, Math.PI * 2);
    g.fill();
  }, 256);
}

/** A scrap of firecracker paper. */
function scrapTexture() {
  return canvasTexture((g, S) => {
    g.fillStyle = '#fff';
    g.translate(S / 2, S / 2);
    g.rotate(0.5);
    g.beginPath();
    g.moveTo(-S * 0.3, -S * 0.16);
    g.lineTo(S * 0.26, -S * 0.22);
    g.lineTo(S * 0.32, S * 0.14);
    g.lineTo(-S * 0.24, S * 0.2);
    g.closePath();
    g.fill();
  }, 64);
}

/** Side of a firecracker (gold bands) or of the tube (cream Greek-key bands, 回纹). */
function paperTexture(meander) {
  return canvasTexture((g, W, H) => {
    g.fillStyle = '#c22a2c';
    g.fillRect(0, 0, W, H);
    if (!meander) {
      g.fillStyle = '#f0c15a';
      g.fillRect(0, H * 0.08, W, H * 0.09);
      g.fillRect(0, H * 0.83, W, H * 0.09);
      return;
    }
    const band = H * 0.075, gap = H * 0.028;
    for (const y of [gap, H - gap - band]) {
      g.fillStyle = '#fdeee0';
      g.fillRect(0, y, W, band * 0.09);
      g.fillRect(0, y + band * 0.91, W, band * 0.09);
      g.strokeStyle = '#fdeee0';
      g.lineWidth = band * 0.085;
      const n = 26, u = W / n, q = band * 0.16;
      for (let i = 0; i < n; i++) {
        const x = i * u, top = y + q, bot = y + band - q, hh = bot - top;
        g.beginPath();
        g.moveTo(x, bot);
        g.lineTo(x, top);
        g.lineTo(x + u * 0.74, top);
        g.lineTo(x + u * 0.74, top + hh * 0.68);
        g.lineTo(x + u * 0.3, top + hh * 0.68);
        g.lineTo(x + u * 0.3, top + hh * 0.36);
        g.moveTo(x, bot);
        g.lineTo(x + u, bot);
        g.stroke();
      }
    }
  }, meander ? 2048 : 64, meander ? 1024 : 128);
}

/* ================================================================ sky */
/** Full-screen sky (clip-space quad). uDay 0 → 1 wipes the poster gradient over the night from the tube. */
export function createBackdrop() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uAspect: { value: 1 },
      uDim: { value: 0 },
      uDay: { value: 0 },
      uFlash: { value: 0 },
      uMouth: { value: new THREE.Vector2(0.5, 0.26) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.999, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAspect; uniform float uDim; uniform float uDay; uniform float uFlash; uniform vec2 uMouth;
      varying vec2 vUv;
      void main() {
        // the poster: cream at the top, peach, orange, orange-red at the foot
        float y = 1.0 - vUv.y;
        vec3 day = mix(vec3(0.996, 0.965, 0.933), vec3(0.965, 0.863, 0.788), smoothstep(0.0, 0.34, y));
        day = mix(day, vec3(0.937, 0.640, 0.439), smoothstep(0.26, 0.66, y));
        day = mix(day, vec3(0.851, 0.290, 0.165), smoothstep(0.58, 1.0, y));
        // the night before: warm black, lit by the firecrackers
        vec2 q = (vUv - vec2(0.5, 0.5)) * vec2(uAspect, 1.0);
        float r = length(q);
        vec3 night = mix(vec3(0.235, 0.050, 0.060), vec3(0.055, 0.016, 0.030), smoothstep(0.0, 0.85, r));
        night += vec3(0.34, 0.11, 0.05) * uFlash * exp(-r * r * 5.0);
        // the launch sweeps the day across the screen
        float d = length((vUv - uMouth) * vec2(uAspect, 1.0));
        float edge = uDay * (length(vec2(max(uAspect, 1.0), 1.0)) + 0.45);
        float lit = 1.0 - smoothstep(edge - 0.3, edge, d);
        vec3 col = mix(night, day, lit);
        col += vec3(1.0, 0.62, 0.25) * lit * (1.0 - lit) * 2.2 * (1.0 - uDay);
        // a letter is open: deep red, so paper and photo stand out
        vec3 dim = mix(vec3(0.52, 0.105, 0.085), vec3(0.26, 0.035, 0.045), smoothstep(0.1, 0.9, r));
        col = mix(col, dim, uDim * 0.9);
        float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        gl_FragColor = vec4(col + (n - 0.5) / 255.0, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return mesh;
}

/* ================================================================ particles */
/** Small CPU particle pool (gravity + drag + fade). Used for paper scraps, sparks and smoke. */
function createPool(n, map, size, blending, { gravity = -4, drag = 0.96, opacity = 1 } = {}) {
  const pos = new Float32Array(n * 3).fill(-999), vel = new Float32Array(n * 3), col = new Float32Array(n * 4);
  const life = new Float32Array(n), max = new Float32Array(n).fill(1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ map, size, vertexColors: true, transparent: true, opacity, blending, depthWrite: false, toneMapped: false }));
  points.frustumCulled = false;
  points.visible = false;
  let next = 0, alive = 0;
  return {
    points,
    emit(x, y, z, vx, vy, vz, seconds, color) {
      const i = next;
      next = (next + 1) % n;
      pos.set([x, y, z], i * 3);
      vel.set([vx, vy, vz], i * 3);
      col.set([color.r, color.g, color.b, 1], i * 4);
      life[i] = max[i] = seconds;
      alive = 1;
    },
    update(dt) {
      points.visible = alive > 0;
      if (!alive) return;
      alive = 0;
      const k = Math.pow(drag, dt * 60);
      for (let i = 0; i < n; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) {
          pos[i * 3 + 1] = -999;
          col[i * 4 + 3] = 0;
          continue;
        }
        alive++;
        for (let a = 0; a < 3; a++) {
          vel[i * 3 + a] *= k;
          pos[i * 3 + a] += vel[i * 3 + a] * dt;
        }
        vel[i * 3 + 1] += gravity * dt;
        col[i * 4 + 3] = Math.min(1, (life[i] / max[i]) * 1.6);
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
  };
}

/* ================================================================ firecrackers */
const STRING = { top: 4.25, bottom: -2.6, rows: 24 };
const CRACKER = { radius: 0.12, height: 0.62, hang: 0.34 }; // hang: from the cord to the middle of a cracker
const crackerMaterial = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0.05, emissive: 0x4a0808, emissiveIntensity: 0.5, toneMapped: false });

/**
 * The string: pairs of crackers on a cord, lit at the bottom, burning upwards. The very last cracker is
 * only a place (lastPose): the tube hangs there, dressed up as one more ordinary cracker.
 */
function createFirecrackers() {
  const group = new THREE.Group();
  const tex = paperTexture(false);
  const { top, bottom, rows } = STRING;
  const n = rows * 2 - 1;
  const geo = new THREE.CylinderGeometry(CRACKER.radius, CRACKER.radius, CRACKER.height, 14);
  geo.translate(0, -CRACKER.hang, 0); // hangs from its fuse
  const mesh = new THREE.InstancedMesh(geo, crackerMaterial(tex), n);
  mesh.frustumCulled = false;
  group.add(mesh);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 6), new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.7, emissive: 0x4a2c08 }));
  group.add(cord);

  // crackers[0] is the lowest one = the first to go off
  const crackers = Array.from({ length: n + 1 }, (_, i) => {
    const row = Math.floor(i / 2), side = i % 2 ? 1 : -1, f = row / (rows - 1);
    return {
      y: lerp(bottom, top, f),
      rot: new THREE.Euler(0, row * 1.15 + (side > 0 ? Math.PI : 0), 0.78 + ((i * 7) % 5) * 0.05, 'YXZ'),
      at: TIMELINE.pops + (TIMELINE.popsEnd - TIMELINE.pops) * Math.pow((i + 0.6) / n, 0.82),
      popped: false,
    };
  });
  const last = crackers.pop();
  const o = new THREE.Object3D();
  const world = new THREE.Vector3();

  /** Writes the instance matrices; returns the y of the lowest cracker that is left. */
  function place(time) {
    let low = top;
    for (let i = 0; i < n; i++) {
      const c = crackers[i];
      o.position.set(0, c.y, 0);
      o.rotation.copy(c.rot);
      o.rotation.z += Math.sin(time * 9 + i) * 0.02;
      o.scale.setScalar(c.popped ? 1e-4 : 1);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      if (!c.popped) low = Math.min(low, c.y);
    }
    mesh.instanceMatrix.needsUpdate = true;
    const high = 9;
    cord.position.y = (low + high) / 2;
    cord.scale.y = high - low;
    return low;
  }

  return {
    group,
    tex,
    /** Where the last cracker hangs right now (world position of its middle + rotation). */
    lastPose(time, pos, quat) {
      o.rotation.copy(last.rot);
      o.rotation.z += Math.sin(time * 9 + n) * 0.02;
      group.updateMatrixWorld();
      pos.set(0, -CRACKER.hang, 0).applyQuaternion(o.quaternion);
      pos.y += last.y;
      group.localToWorld(pos);
      quat.copy(o.quaternion).premultiply(group.quaternion);
    },
    reset() { for (const c of crackers) c.popped = false; },
    /** @returns y of the burning end; calls onPop(worldPosition) for every cracker that goes off now. */
    update(t, time, onPop) {
      for (const c of crackers) {
        if (c.popped || t < c.at) continue;
        c.popped = true;
        world.set(0, -0.4, 0).applyEuler(c.rot);
        world.y += c.y;
        onPop(group.localToWorld(world));
      }
      return place(time);
    },
    dispose() { tex.dispose(); },
  };
}

/* ================================================================ the tube */
function createTube(crackerTex) {
  const { radius: R, height: H } = TUBE;
  const tex = paperTexture(true);
  // flat poster colours with a little shading towards the edges (baked into the vertex colours)
  const side = new THREE.CylinderGeometry(R, R, H, 64, 1, true);
  const col = [], normal = side.attributes.normal;
  for (let i = 0; i < normal.count; i++) {
    const k = 0.97 - 0.3 * Math.pow(Math.abs(normal.getX(i) + 0.12), 2.4);
    col.push(k, k * 0.98, k * 0.98);
  }
  side.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mats = [
    new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, toneMapped: false }),
    new THREE.MeshBasicMaterial({ color: 0xcf3a38, toneMapped: false }),
    new THREE.MeshBasicMaterial({ color: 0x8f1d20, toneMapped: false }),
  ];
  const base = mats.map((m) => m.color.clone());
  const body = new THREE.Group();
  const disc = (r, y, mat, down) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 56), mat);
    m.rotation.x = down ? Math.PI / 2 : -Math.PI / 2;
    m.position.y = y;
    return m;
  };
  body.add(new THREE.Mesh(side, mats[0]), disc(R, H / 2, mats[1]), disc(R * 0.32, H / 2 + 0.004, mats[2]), disc(R, -H / 2, mats[2], true));
  // the fuse, burnt away at the launch
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, H / 2, 0), new THREE.Vector3(0.02, H / 2 + 0.3, 0), new THREE.Vector3(0.2, H / 2 + 0.42, 0));
  const fuse = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.022, 6), new THREE.MeshBasicMaterial({ color: 0xe9b04a, toneMapped: false }));
  body.add(fuse);
  // the disguise: an ordinary cracker's paper around the tube, fading while it falls
  const paper = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.01, R * 1.01, H * 1.01, 32), crackerMaterial(crackerTex));
  paper.material.transparent = true;
  body.add(paper);
  return {
    body,
    fuse,
    /** 1 = looks like any other firecracker … 0 = the firework tube */
    disguise(k) {
      paper.visible = k > 0;
      paper.material.opacity = k;
    },
    setLight(k) { mats.forEach((m, i) => m.color.copy(base[i]).multiplyScalar(k)); },
    dispose() { tex.dispose(); },
  };
}

/* ================================================================ calligraphy */
/** "贺新年" in brush strokes, top to bottom, with a small 丁未 seal (the lunar year that starts in Feb 2027). */
function createCalligraphy() {
  const W = 512, H = 1440, height = 4.5;
  const draw = (g, color) => {
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `460px ${BRUSH}`;
    ['贺', '新', '年'].forEach((ch, i) => g.fillText(ch, W / 2 - (i === 1 ? 14 : 0), 250 + i * 445));
  };
  // red channel = the strokes, green channel = a soft halo that lifts the text off the sky
  const tex = canvasTexture((g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    g.save();
    g.shadowColor = '#0f0';
    g.shadowBlur = 46;
    draw(g, '#0f0');
    draw(g, '#0f0');
    g.restore();
    draw(g, '#ff0');
    g.beginPath();
    g.roundRect(W - 92, H - 178, 68, 132, 8);
    g.fill();
    g.fillStyle = '#0f0';
    g.font = `56px ${BRUSH}`;
    g.fillText('丁', W - 58, H - 142);
    g.fillText('未', W - 58, H - 82);
  }, W, H);
  tex.colorSpace = THREE.NoColorSpace;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: tex }, uReveal: { value: 0 }, uOpacity: { value: 1 }, uInk: { value: raw(0xc4211f) }, uPaper: { value: raw(0xfff1e2) } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex; uniform float uReveal; uniform float uOpacity; uniform vec3 uInk; uniform vec3 uPaper;
      varying vec2 vUv;
      void main() {
        vec4 t = texture2D(uTex, vUv);
        // written from the top down, with a ragged brush edge
        float n = fract(sin(dot(floor(vUv * vec2(70.0, 190.0)), vec2(12.9898, 78.233))) * 43758.5453);
        float front = uReveal * 1.35;
        float on = 1.0 - smoothstep(front - 0.16, front, 1.0 - vUv.y + vUv.x * 0.05 + n * 0.07);
        float a = max(t.r, t.g * 0.62) * on * uOpacity;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(uPaper, uInk, t.r), a);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false, // always readable: polaroids passing in front turn see-through (FestiveScene)
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry((height * W) / H, height), mat);
  mesh.renderOrder = 4;
  return { mesh, mat, tex };
}

/* ================================================================ the whole scene piece */
/**
 * @param {ReturnType<typeof sceneCounts>} counts
 * @param {(event: 'pop'|'fall'|'land'|'launch') => void} emit sound cues
 * @returns API: root (static), bouquetGroup (spins), update(), addSpin(), intro state …
 */
export function createFestive(counts, pixelRatio, emit = () => {}) {
  const root = new THREE.Group();
  const bouquetGroup = new THREE.Group();
  root.add(bouquetGroup);
  const glow = glowTexture(), spark = sparkTexture(), scrap = scrapTexture();
  const disposables = [glow, spark, scrap];
  const T = TIMELINE;

  /* ---- state */
  let clock = 0;          // intro clock (s); frozen until play()
  let prevT = 0;
  let started = false;
  let spin = 0;           // spin impulse (rad/s), decays
  let scatter = 0;        // shown scatter amount
  let dim = 1;
  let day = 0;
  let flash = 0;          // how bright the firecrackers light the night right now
  let shake = 0;
  let confettiOpacity = 1;
  let disposed = false;

  /* ---- firecrackers + tube */
  const string = createFirecrackers();
  root.add(string.group);
  const tube = createTube(string.tex);
  root.add(tube.body);
  disposables.push(string, tube);

  const fireLight = new THREE.PointLight(0xffa04a, 0, 9, 1.4);
  root.add(fireLight);
  const sprite = (map, color, order) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, opacity: 0, blending: ADD, depthWrite: false, depthTest: false, toneMapped: false }));
    s.renderOrder = order;
    root.add(s);
    return s;
  };
  const halo = sprite(glow, 0xffa640, 7);
  const flashes = Array.from({ length: 7 }, () => ({ s: sprite(spark, 0xffe0a0, 8), life: 0, size: 1 }));
  let flashNext = 0;

  const scraps = createPool(counts.shreds, scrap, 0.17, NORMAL, { gravity: -4.4, drag: 0.965 });
  const sparks = createPool(260, glow, 0.15, ADD, { gravity: -5, drag: 0.95 });
  const smoke = createPool(46, glow, 2.1, NORMAL, { gravity: 0.25, drag: 0.97, opacity: 0.085 });
  scraps.points.renderOrder = 6;
  sparks.points.renderOrder = 8;
  smoke.points.renderOrder = 5;
  root.add(scraps.points, sparks.points, smoke.points);
  const RED = [0xd32f2f, 0xb71c1c, 0xe8503a, 0xf0b44c].map((h) => new THREE.Color(h));
  const FIRE = [0xfff0c0, 0xffc45a, 0xff8a3a].map((h) => new THREE.Color(h));
  const GREY = new THREE.Color(0xd8b8a8);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const rnd = (k) => (Math.random() - 0.5) * 2 * k;

  function explode(at, power) {
    const f = flashes[(flashNext = (flashNext + 1) % flashes.length)];
    f.s.position.copy(at);
    f.s.material.rotation = Math.random() * 6;
    f.life = 1;
    f.size = 1.5 * power;
    for (let i = 0; i < 9 * power * (counts.shreds / 520); i++) scraps.emit(at.x, at.y, at.z, rnd(3.4) * power, rnd(2.6) * power + 1.4, rnd(2.4) * power, 0.9 + Math.random() * 1.1, pick(RED));
    for (let i = 0; i < 5 * power; i++) sparks.emit(at.x, at.y, at.z, rnd(4) * power, rnd(4) * power, rnd(3), 0.25 + Math.random() * 0.3, pick(FIRE));
    if (Math.random() < 0.6) smoke.emit(at.x + rnd(0.2), at.y, at.z, rnd(0.5), 0.5, rnd(0.2), 1.2 + Math.random(), GREY);
    flash = Math.min(1, flash + 0.5 * power);
    fireLight.position.set(at.x, at.y, at.z + 1.2);
  }

  /* ---- paper-cut icons: one instanced draw call */
  const atlas = new THREE.CanvasTexture(iconAtlas(counts.atlas));
  atlas.anisotropy = 4;
  disposables.push(atlas);
  const N = counts.icons;
  const quad = new THREE.PlaneGeometry(1, 1);
  const iconGeo = new THREE.InstancedBufferGeometry();
  iconGeo.index = quad.index;
  iconGeo.setAttribute('position', quad.attributes.position);
  iconGeo.setAttribute('uv', quad.attributes.uv);
  iconGeo.instanceCount = N;
  // how often an icon appears (1 unless listed); the small round ones fill the gaps
  const OFTEN = { bead: 5, firework: 3, swirl: 2, coin: 2, lantern: 2, dumpling: 2, ingot: 2, haws: 2, year: 2, goat: 2, plum: 2 };
  const deck = ICONS.flatMap((name, i) => Array(OFTEN[name] || 1).fill(i));
  const inks = [0xd2302c, 0xc42826, 0xd2302c, 0xdb4a30, 0xb9201f, 0xd08a1e].map(raw);
  const home = [], scat = [], cell = [], info = [], col = [];
  for (let i = 0; i < N; i++) {
    const id = deck[(i * 17 + 3) % deck.length], name = ICONS[id];
    const h = (i + 0.5) / N;
    const p = bouquetPoint(h, i * GOLDEN, 0.4 + 0.74 * Math.sqrt((i * 0.618034) % 1));
    home.push(p.x, p.y, p.z);
    const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1), r = 4 + Math.random() * 5.5;
    scat.push(Math.sin(ph) * Math.cos(th) * r, Math.cos(ph) * r * 0.62 + 0.3, Math.min(3, Math.sin(ph) * Math.sin(th) * r - 1));
    cell.push(id % ATLAS_GRID, Math.floor(id / ATLAS_GRID));
    const size = name === 'bead' || name === 'swirl' ? 0.22 + Math.random() * 0.2 : 0.46 + Math.random() * 0.5;
    info.push(size, rnd(0.45), Math.random() * Math.PI * 2, 0.02 + h * 0.5 + Math.random() * 0.9); // size, tilt, phase, launch delay
    const ink = inks[i % inks.length];
    col.push(ink.r, ink.g, ink.b);
  }
  const inst = (arr, n) => new THREE.InstancedBufferAttribute(new Float32Array(arr), n);
  iconGeo.setAttribute('aHome', inst(home, 3));
  iconGeo.setAttribute('aScatterPos', inst(scat, 3));
  iconGeo.setAttribute('aCell', inst(cell, 2));
  iconGeo.setAttribute('aInfo', inst(info, 4));
  iconGeo.setAttribute('aColor', inst(col, 3));
  const iconMat = new THREE.ShaderMaterial({
    uniforms: {
      uTex: { value: atlas }, uTime: { value: 0 }, uLaunch: { value: 0 }, uScatter: { value: 0 }, uSpread: { value: 1 },
      uDimFactor: { value: 1 }, uMouth: { value: MOUTH_Y }, uText: { value: new THREE.Vector4(0, TEXT.y, TEXT.halfW, TEXT.halfH) }, uTextOn: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aHome; attribute vec3 aScatterPos; attribute vec2 aCell; attribute vec4 aInfo; attribute vec3 aColor;
      uniform float uTime; uniform float uLaunch; uniform float uScatter; uniform float uSpread; uniform float uMouth;
      uniform vec4 uText; uniform float uTextOn;
      varying vec2 vUv; varying vec3 vColor; varying float vAlpha;
      mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
      void main() {
        float size = aInfo.x, phase = aInfo.z;
        float p = clamp((uLaunch - aInfo.w) / 1.15, 0.0, 1.0);
        float e = 1.0 - pow(1.0 - p, 3.0);
        vec3 pos = mix(vec3(0.0, uMouth, 0.0), aHome * vec3(uSpread, 1.0, uSpread), vec3(e * e, e, e * e)); // up first, then out
        pos.y += sin(p * 3.14159) * 0.7 + sin(uTime * 0.9 + phase) * 0.07 * e;
        float s = uScatter;
        vec3 far = aScatterPos;
        far.y += sin(uTime * 0.7 + phase) * 0.25;
        pos = mix(pos, far, s);
        pos.xz = turn(s * (1.0 - s) * 3.6) * pos.xz;
        vec4 world = modelMatrix * vec4(pos, 1.0);
        vec4 mv = viewMatrix * world;
        float rot = aInfo.y + sin(uTime * 0.8 + phase * 2.0) * 0.1 + (1.0 - e) * 7.0 * sign(aInfo.y) + s * sin(uTime * 0.4 + phase) * 0.4;
        mv.xy += turn(rot) * position.xy * size * smoothstep(0.0, 0.5, p) * (1.0 + s * 0.25);
        gl_Position = projectionMatrix * mv;
        vUv = (vec2(aCell.x, ${(ATLAS_GRID - 1).toFixed(1)} - aCell.y) + uv) / ${ATLAS_GRID.toFixed(1)};
        vColor = aColor;
        // icons behind are fainter; none may cover the calligraphy or sit on the camera
        float depth = mix(0.42, 1.0, smoothstep(-3.6, 1.6, world.z));
        float nearText = (1.0 - smoothstep(uText.z, uText.z + 0.4, abs(world.x - uText.x) - size * 0.3))
                       * (1.0 - smoothstep(uText.w, uText.w + 0.4, abs(world.y - uText.y) - size * 0.3));
        vAlpha = depth * (1.0 - nearText * uTextOn) * smoothstep(0.0, 0.08, p) * smoothstep(2.5, 6.0, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex; uniform float uDimFactor;
      varying vec2 vUv; varying vec3 vColor; varying float vAlpha;
      void main() {
        float a = texture2D(uTex, vUv).a * vAlpha;
        if (a < 0.01) discard;
        // while a letter is open the icons sink back into the dark red
        gl_FragColor = vec4(mix(vec3(0.72, 0.17, 0.13), vColor, uDimFactor), a * mix(0.5, 1.0, uDimFactor));
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const icons = new THREE.Mesh(iconGeo, iconMat);
  icons.frustumCulled = false;
  icons.renderOrder = 3;
  bouquetGroup.add(icons);

  /* ---- "贺新年" (drawn once the brush font is ready) */
  let script = null;
  const ready = brushFontReady().then(() => {
    if (disposed) return;
    script = createCalligraphy();
    script.mesh.position.y = TEXT.y;
    script.mesh.visible = false;
    root.add(script.mesh);
    disposables.push(script.tex);
  });

  /* ---- streaks shooting out of the tube */
  const strokes = [ // x0, y0, bend x, bend y, x1, y1, width, colour
    [-0.28, 0.2, -0.36, 0.9, -0.92, 1.75, 0.052, 0xd2302c], [-0.16, 0.45, -0.2, 1.2, -0.42, 1.95, 0.04, 0xe0562c],
    [-0.02, 0.4, 0, 0.9, -0.1, 1.35, 0.026, 0xd2302c], [0.18, 0.2, 0.3, 1.0, 0.75, 1.85, 0.052, 0xe0562c],
    [0.42, 0.95, 0.6, 1.5, 0.95, 2.1, 0.028, 0xd2302c], [-0.6, 1.25, -0.8, 1.75, -1.1, 2.1, 0.028, 0xd2302c],
    [0.58, 0.75, 0.85, 1.15, 1.2, 1.4, 0.024, 0xd2302c], [1.02, 1.2, 1.25, 1.5, 1.55, 1.62, 0.018, 0xe0562c],
    [-0.72, 1.0, -0.95, 1.3, -1.3, 1.5, 0.02, 0xe0562c],
  ];
  const stPos = [], stT = [], stCol = [], stIdx = [], SEG = 18;
  strokes.forEach(([x0, y0, bx, by, x1, y1, w, hex], s) => {
    const curve = new THREE.QuadraticBezierCurve(new THREE.Vector2(x0, y0), new THREE.Vector2(bx, by), new THREE.Vector2(x1, y1));
    const c = raw(hex);
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG, p = curve.getPoint(u), d = curve.getTangent(u), k = w * Math.pow(Math.sin(Math.PI * (0.06 + 0.9 * u)), 0.8);
      const b = stPos.length / 3;
      stPos.push(p.x - d.y * k, p.y + d.x * k, 0, p.x + d.y * k, p.y - d.x * k, 0);
      stT.push(u, s * 0.37, u, s * 0.37);
      stCol.push(c.r, c.g, c.b, c.r, c.g, c.b);
      if (i < SEG) stIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  });
  const stGeo = new THREE.BufferGeometry();
  stGeo.setAttribute('position', new THREE.Float32BufferAttribute(stPos, 3));
  stGeo.setAttribute('aT', new THREE.Float32BufferAttribute(stT, 2));
  stGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(stCol, 3));
  stGeo.setIndex(stIdx);
  const stMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
    vertexShader: /* glsl */ `attribute vec2 aT; attribute vec3 aColor; varying vec2 vT; varying vec3 vColor;
      void main() { vT = aT; vColor = aColor; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uOpacity; varying vec2 vT; varying vec3 vColor;
      void main() {
        float head = fract(uTime * 0.42 + vT.y) * 2.6; // each streak shoots up, stays a moment, fades from below
        float a = (1.0 - smoothstep(head - 0.25, head, vT.x)) * smoothstep(head - 1.7, head - 1.2, vT.x);
        gl_FragColor = vec4(vColor, a * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const streaks = new THREE.Mesh(stGeo, stMat);
  streaks.position.y = MOUTH_Y;
  streaks.renderOrder = 2;
  root.add(streaks);

  /* ---- embers from the mouth + confetti in the air (motion in the shaders) */
  const papers = [0xd2302c, 0xe0562c, 0xe6a52e, 0xb9201f, 0xfff3e2].map(raw);
  function dust(n, place, motion, order) {
    const p = new Float32Array(n * 3), seed = new Float32Array(n * 2), c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p.set(place(), i * 3);
      seed.set([Math.random(), Math.random()], i * 2);
      papers[i % papers.length].toArray(c, i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));
    geo.setAttribute('aColor', new THREE.BufferAttribute(c, 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPx: { value: pixelRatio }, uOpacity: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec2 aSeed; attribute vec3 aColor; uniform float uTime; uniform float uPx;
        varying vec3 vColor; varying float vAlpha; varying vec2 vTurn;
        void main() {
          vec3 pos = position; float size; float alpha; vec2 turn;
          ${motion}
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = size * uPx * (1000.0 / -mv.z);
          vColor = aColor; vAlpha = alpha * smoothstep(1.5, 4.0, -mv.z); vTurn = turn;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity; varying vec3 vColor; varying float vAlpha; varying vec2 vTurn;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float c = cos(vTurn.x), s = sin(vTurn.x);
          q = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
          if (abs(q.x) > 0.2 || abs(q.y) > 0.34 * max(0.12, abs(cos(vTurn.y)))) discard; // a fluttering slip of paper
          gl_FragColor = vec4(vColor, vAlpha * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = order;
    root.add(points);
    return { points, u: mat.uniforms };
  }
  const embers = dust(counts.embers, () => [0, MOUTH_Y, 0], /* glsl */ `
    float k = fract(uTime * (0.22 + aSeed.x * 0.2) + aSeed.y);
    float a = aSeed.y * 40.0, spread = (0.25 + aSeed.x) * 1.5;
    pos += vec3(cos(a) * spread * k, k * (2.6 + aSeed.x * 2.4) - k * k * 2.2, sin(a) * spread * k);
    size = 0.06 + aSeed.x * 0.05; alpha = smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.6, 1.0, k)); turn = vec2(a + uTime * 3.0, uTime * 5.0 + a);
  `, 2);
  const confetti = dust(counts.confetti, () => [rnd(11), rnd(8), rnd(6) - 1], /* glsl */ `
    pos.y = mod(pos.y + 8.0 - uTime * (0.35 + aSeed.x * 0.5), 16.0) - 8.0;
    pos.x += sin(uTime * (0.5 + aSeed.y) + aSeed.x * 6.28) * 0.5;
    size = 0.07 + aSeed.y * 0.07; alpha = 0.85; turn = vec2(aSeed.x * 6.28 + sin(uTime * 0.8 + aSeed.y * 9.0), uTime * (1.5 + aSeed.x * 2.0) + aSeed.y * 6.28);
  `, 6);

  /* ---- one frame */
  /** The string of firecrackers and everything that glows around it. */
  function updateString(t, step, time) {
    const on = t < T.launch;
    string.group.visible = halo.visible = on;
    if (on) {
      string.group.rotation.z = Math.sin(time * 1.3) * 0.018 + rnd(0.012) * flash;
      string.group.position.y = span(t, T.land, T.launch) ** 2 * 3; // the bare cord is pulled away
      const low = string.update(t, time, (p) => {
        explode(p, 1);
        emit('pop');
      });
      const burning = started && t < T.popsEnd + 0.1; // the glow sits at the burning end, then follows the last cracker
      halo.position.set(0, burning ? low - 0.35 : tube.body.position.y, 0.2);
      halo.scale.setScalar(2.2 + flash * 4.5 + Math.sin(time * 31) * 0.2);
      halo.material.opacity = started ? (burning ? 0.5 : 0.16) + flash * 0.35 : 0.22;
      if (burning && Math.random() < step * 60) sparks.emit(rnd(0.06), low - 0.4, 0.1, rnd(1.4), rnd(1.2), rnd(1), 0.3, pick(FIRE));
    }
    fireLight.intensity = t < T.launch + 0.5 ? (started ? 1.6 : 2.4) + flash * 6 : 0;
    if (!started) fireLight.position.set(0.6, 0.5, 2.4);
  }

  const hung = new THREE.Vector3(), hungQ = new THREE.Quaternion(), tumble = new THREE.Quaternion(), euler = new THREE.Euler();
  /** The last cracker is knocked off by the last bang, falls, turns into the tube on the way, and kicks back at the launch. */
  function updateTube(t, time, breathe) {
    const b = tube.body;
    const fall = span(t, T.fall, T.land), arc = Math.sin(fall * Math.PI), grown = smooth(fall);
    tube.disguise(1 - smooth(span(fall, 0.25, 0.75)));
    tube.fuse.visible = fall > 0.5 && t < T.launch;
    if (fall < 1) string.lastPose(time, hung, hungQ);
    const landed = t - T.land, fired = t - T.launch;
    let sx = 1, sy = 1, jitter = 0;
    if (landed >= 0) {
      const w = Math.exp(-landed * 6) * Math.cos(landed * 21) * 0.26;
      sy -= w;
      sx += w * 0.6;
      if (fired < 0) {
        jitter = span(t, T.land + 0.3, T.launch);
        sy -= jitter * 0.1;
        sx += jitter * 0.05;
      } else {
        const k = Math.exp(-fired * 5) * Math.cos(fired * 18) * 0.3;
        sy -= k;
        sx += k * 0.45;
        if (breathe) sy += Math.sin(time * 5.3) * 0.006 * span(fired, 1.5, 2.5);
      }
    }
    const wide = lerp(CRACKER.radius / TUBE.radius, 1, grown), tall = lerp(CRACKER.height / TUBE.height, 1, grown);
    b.scale.set(wide * sx, tall * sy, wide * sx);
    b.position.set(hung.x * (1 - grown) + arc * 0.5 + rnd(0.03) * jitter, lerp(hung.y, TUBE.y, fall * (0.3 + 0.7 * fall)), hung.z * (1 - grown) + arc * 1.6);
    if (landed >= 0) b.position.y -= (TUBE.height / 2) * (1 - sy); // stands on the ground
    if (fall < 1) {
      tumble.setFromEuler(euler.set(arc * 0.5, 0, -grown * Math.PI * 2));
      b.quaternion.copy(hungQ).slerp(UPRIGHT, grown).premultiply(tumble);
    } else b.rotation.set(0, 0, rnd(0.025) * jitter);
  }

  /** One-off effects when the clock passes a point of the timeline. */
  function cues(t) {
    const crossed = (x) => prevT < x && t >= x;
    const foot = TUBE.y - TUBE.height / 2;
    if (crossed(T.fall)) emit('fall');
    if (crossed(T.land)) {
      shake = 0.5;
      emit('land');
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 2.6, c = Math.cos(a), s = Math.sin(a);
        scraps.emit(c * 0.5, foot, s * 0.5, c * v, 0.8 + Math.random() * 2.2, s * v, 1 + Math.random() * 0.6, pick(RED));
      }
      for (let i = 0; i < 8; i++) smoke.emit(rnd(1), foot + 0.15, rnd(0.4), rnd(1.6), 0.2, 0, 1.1, GREY);
    }
    if (crossed(T.launch)) {
      shake = 1;
      emit('launch');
      explode(MOUTH, 3.2);
      for (let i = 0; i < 70; i++) scraps.emit(rnd(0.2), MOUTH_Y, rnd(0.2), rnd(2.6), 5 + Math.random() * 8, rnd(2), 1.2 + Math.random(), pick(RED));
    }
  }

  /**
   * @param dt seconds, time seconds, dimTarget 1 normal … 0.38 while a letter is open, autoSpin bool, scatterTarget 0|1
   */
  function update(dt, time, dimTarget, autoSpin, scatterTarget) {
    const step = Math.min(Math.max(dt, 0.004), 0.05);
    if (started) clock = Math.min(T.end + 1, clock + step);
    const t = clock;
    flash = Math.max(0, flash - step * 4.5);
    shake = Math.max(0, shake - step * 2.4);

    updateString(t, step, time);
    updateTube(t, time, autoSpin);
    cues(t);
    if (started && t > T.land && t < T.launch && Math.random() < step * 90) sparks.emit(0.2 + rnd(0.05), MOUTH_Y + 0.4, 0, rnd(1.6), Math.random() * 2, rnd(1), 0.3, pick(FIRE));
    for (const f of flashes) {
      f.life = Math.max(0, f.life - step * 6.5);
      f.s.visible = f.life > 0;
      f.s.material.opacity = f.life;
      f.s.scale.setScalar(f.size * (1.25 - f.life * 0.5));
    }
    scraps.update(step);
    sparks.update(step);
    smoke.update(step);

    /* the firework */
    const l = t - T.launch;
    day = smooth(span(l, 0, 1.05));
    scatter = t < T.end ? 0 : lerp(scatter, scatterTarget, Math.min(1, step * 3.4));
    dim = lerp(dim, dimTarget, Math.min(1, step * 4.5));
    const lit = clamp((dim - 0.38) / 0.62, 0, 1); // 0 = a letter is open
    tube.setLight(lerp(0.62, 1, day) * lerp(0.55, 1, lit));

    icons.visible = streaks.visible = embers.points.visible = confetti.points.visible = l > 0;
    const iu = iconMat.uniforms;
    iu.uTime.value = time;
    iu.uLaunch.value = Math.max(0, l);
    iu.uScatter.value = scatter;
    iu.uDimFactor.value = lit;
    iu.uTextOn.value = smooth(span(l, 0.9, 1.6)) * (1 - scatter);
    if (script) {
      const reveal = span(l, 1.1, 2.9), o = (1 - smooth(clamp(scatter * 1.6, 0, 1))) * lerp(0.16, 1, lit);
      script.mesh.visible = reveal > 0 && o > 0.01;
      script.mat.uniforms.uReveal.value = reveal;
      script.mat.uniforms.uOpacity.value = o;
      script.mesh.scale.setScalar(1 + scatter * 0.25 + Math.sin(time * 0.9) * 0.006);
    }
    stMat.uniforms.uTime.value = embers.u.uTime.value = confetti.u.uTime.value = time;
    stMat.uniforms.uOpacity.value = span(l, 0.05, 0.3) * (1 - scatter) * lerp(0.2, 1, lit);
    embers.u.uOpacity.value = span(l, 0.2, 0.8) * (1 - scatter) * lit;
    confetti.u.uOpacity.value = span(l, 0.8, 2.2) * confettiOpacity * 0.8;

    // spin: idle drift + a swirl while the firework opens + the visitor's impulse (decays)
    const swirl = l > 0 && l < 3.6 ? 0.75 * Math.sin((l / 3.6) * Math.PI) : 0;
    bouquetGroup.rotation.y += ((autoSpin ? 0.13 + swirl : 0) + spin) * step;
    spin *= Math.exp(-2.3 * step);
    if (Math.abs(spin) < 2e-3) spin = 0;
    prevT = t;
  }

  return {
    root,
    bouquetGroup,
    /** Resolves once everything is drawn; `textures` can then be uploaded ahead of time. */
    ready,
    get textures() { return disposables.filter((d) => d.isTexture); },
    update,
    /** clock: seconds since the fuse was lit · launch: seconds since the firework went off (negative before) */
    intro: () => ({ clock, launch: clock - T.launch, active: clock < T.end }),
    /** 'full' = firecrackers first · 'launch' = straight to the firework · 'skip' = already in place */
    play(mode = 'full') {
      started = true;
      clock = prevT = mode === 'full' ? 0 : mode === 'launch' ? T.launch - 0.12 : T.end;
      if (mode === 'full') string.reset();
    },
    /** Jump ahead to the launch (a click while the firecrackers are still burning). */
    hurry() {
      if (started && clock < T.launch - 0.12) clock = prevT = T.launch - 0.12;
    },
    get started() { return started; },
    get day() { return day; },
    get flash() { return flash; },
    get shake() { return shake; },
    addSpin(v) { spin = clamp(spin + v, -5.5, 5.5); },
    setSpread(v) { iconMat.uniforms.uSpread.value = v; },
    setConfettiOpacity(v) { confettiOpacity = v; },
    setPixelRatio(pr) { embers.u.uPx.value = confetti.u.uPx.value = pr; },
    dispose() {
      disposed = true;
      for (const d of disposables) d.dispose();
    },
  };
}

/* ================================================================ wand */
/** Where the tip of the brush is in its picture (0…1 from the bottom left corner). */
const BRUSH_TIP = { x: 0.5, y: 0.03 };

/** A New Year calligraphy brush (毛笔): red lacquer, gold ferrule, tip dipped in vermilion, a tassel at the end. */
function writingBrushTexture() {
  return canvasTexture((g, W, H) => {
    const c = W / 2;
    const hair = new Path2D(`M${c} ${H * 0.97} C${c - 10} ${H * 0.9} ${c - 37} ${H * 0.86} ${c - 33} ${H * 0.79} Q${c - 29} ${H * 0.745} ${c - 20} ${H * 0.715} H${c + 20} Q${c + 29} ${H * 0.745} ${c + 33} ${H * 0.79} C${c + 37} ${H * 0.86} ${c + 10} ${H * 0.9} ${c} ${H * 0.97}Z`);
    const rod = new Path2D();
    rod.roundRect(c - 16, H * 0.17, 32, H * 0.52, 8);
    const ferrule = new Path2D();
    ferrule.roundRect(c - 24, H * 0.665, 48, H * 0.06, 8);
    const cap = new Path2D();
    cap.roundRect(c - 19, H * 0.15, 38, H * 0.035, 8);
    const loop = new Path2D(`M${c} ${H * 0.15} C${c - 26} ${H * 0.07} ${c + 34} ${H * 0.03} ${c + 44} ${H * 0.1}`);
    const tassel = new Path2D(`M${c + 36} ${H * 0.1} h16 l10 ${H * 0.115} q-18 10 -36 0Z`);
    // a cream rim keeps it readable in front of the red icons
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = '#fff6ea';
    g.lineWidth = 14;
    for (const path of [hair, rod, ferrule, cap, loop, tassel]) g.stroke(path);

    g.strokeStyle = '#d99a2b';
    g.lineWidth = 5;
    g.stroke(loop);
    g.fillStyle = '#c8232a';
    g.fill(tassel);
    g.fillStyle = '#e8b04a';
    g.fillRect(c + 34, H * 0.098, 20, 12);
    g.strokeStyle = 'rgba(110,12,20,0.5)';
    g.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.moveTo(c + 38 + i * 3, H * 0.115);
      g.lineTo(c + 31 + i * 6.5, H * 0.21);
      g.stroke();
    }

    const across = (w, stops) => {
      const l = g.createLinearGradient(c - w, 0, c + w, 0);
      stops.forEach((col, i) => l.addColorStop(i / (stops.length - 1), col));
      return l;
    };
    g.fillStyle = across(16, ['#7c1119', '#d8363a', '#a91c25', '#6d0d15']);
    g.fill(rod);
    const gold = across(24, ['#b9761c', '#ffe39a', '#e0a136', '#a8650f']);
    g.fillStyle = gold;
    g.fill(ferrule);
    g.fill(cap);
    g.fillRect(c - 16, H * 0.215, 32, 5);
    g.fillRect(c - 16, H * 0.63, 32, 5);

    g.save();
    g.clip(hair);
    const ink = g.createLinearGradient(0, H * 0.71, 0, H * 0.97);
    ink.addColorStop(0, '#f3e2c6');
    ink.addColorStop(0.3, '#ecd0ac');
    ink.addColorStop(0.52, '#c9302b');
    ink.addColorStop(1, '#a3151d');
    g.fillStyle = ink;
    g.fillRect(0, H * 0.7, W, H * 0.3);
    g.strokeStyle = 'rgba(90,20,16,0.22)';
    for (let i = -5; i <= 5; i++) {
      g.beginPath();
      g.moveTo(c + i * 4, H * 0.71);
      g.quadraticCurveTo(c + i * 8, H * 0.84, c, H * 0.97);
      g.stroke();
    }
    g.restore();
  }, 192, 768);
}

/** Bristle marks along a stroke (white; u runs along it, v across). */
function inkTexture() {
  return canvasTexture((g, W, H) => {
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillRect(0, H * 0.08, W, H * 0.84);
    g.fillStyle = '#fff';
    for (let i = 0; i < 26; i++) g.fillRect(0, H * (0.04 + Math.random() * 0.9), W, 1 + Math.random() * 3);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 7; i++) {
      g.fillStyle = `rgba(0,0,0,${0.2 + Math.random() * 0.4})`;
      g.fillRect(0, H * (0.1 + Math.random() * 0.8), W, 1 + Math.random() * 1.5);
    }
  }, 32, 64);
}

/** One round brush stroke: starts full at the top, runs dry where it ends. */
function circleTexture() {
  return canvasTexture((g, S) => {
    g.translate(S / 2, S / 2);
    g.strokeStyle = '#fff';
    const steps = 90;
    for (let j = 0; j < 34; j++) {
      const u = (j / 33) * 2 - 1, dry = 0.8 + Math.random() * 0.22;
      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        if (t > dry) break;
        const w = lerp(0.034, 0.017, t) * Math.min(1, 0.45 + t * 7);
        const a = Math.PI / 2 + t * Math.PI * 2;
        g.lineWidth = S * 0.0032;
        g.globalAlpha = 0.95 - 0.35 * t;
        g.beginPath();
        g.arc(0, 0, S * (0.452 - 0.012 * t + u * w), -a, -a - (Math.PI * 2.4) / steps, true);
        g.stroke();
      }
    }
  }, 512);
}

/**
 * The cursor is a writing brush: its tip is the pointer, it leaves a stroke of vermilion that dries up,
 * and it draws a circle around the item it is locked onto. Opening an item gives a burst of paper scraps.
 */
export function createWand() {
  const group = new THREE.Group();
  const tex4 = scrapTexture(), texInk = inkTexture(), texBrush = writingBrushTexture(), texCircle = circleTexture();

  const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: texBrush, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  head.center.set(BRUSH_TIP.x, BRUSH_TIP.y);
  head.scale.set(0.27, 1.08, 1);
  let lean = -0.62;
  group.add(head);

  /** A flat strip of `n` segments that faces the camera. */
  function strip(n, material) {
    const pos = new Float32Array((n + 1) * 6), uv = new Float32Array((n + 1) * 4), idx = [];
    for (let i = 0; i <= n; i++) {
      uv.set([i / n, 0, i / n, 1], i * 4);
      const a = i * 2;
      if (i < n) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    return {
      mesh,
      /** at(u, out) gives the centre line, width(u) half the width. */
      shape(at, width, camPos) {
        for (let i = 0; i <= n; i++) {
          const u = i / n;
          at(u, p);
          at(Math.min(1, u + 0.02), p2);
          if (u > 0.98) { at(u - 0.02, tan); p2.copy(p).multiplyScalar(2).sub(tan); }
          tan.subVectors(p2, p);
          side.crossVectors(tan, toCam.subVectors(camPos, p));
          if (side.lengthSq() < 1e-12) side.set(1, 0, 0);
          side.setLength(Math.max(1e-5, width(u)));
          pos.set([p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z], i * 6);
        }
        geo.attributes.position.needsUpdate = true;
      },
    };
  }
  const inkMaterial = (opacity) => new THREE.MeshBasicMaterial({ map: texInk, color: 0xb71c22, transparent: true, opacity, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false });

  // the stroke behind the tip: the last places of the tip, each one drying up
  const DRY = 0.4, marks = [];
  const stroke = strip(72, inkMaterial(0.5));
  const path = new THREE.CatmullRomCurve3([]);

  // gold flecks shaken off the brush
  const T = 120;
  const tPos = new Float32Array(T * 3), tVel = new Float32Array(T * 3), tLife = new Float32Array(T), tMax = new Float32Array(T).fill(0.65), tCol = new Float32Array(T * 4);
  for (let i = 0; i < T; i++) tPos[i * 3 + 1] = -999;
  let tNext = 0;
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 4));
  const trail = new THREE.Points(trailGeo, new THREE.PointsMaterial({ size: 0.09, map: tex4, vertexColors: true, transparent: true, opacity: 0.94, blending: NORMAL, depthWrite: false, toneMapped: false }));
  trail.frustumCulled = false;
  group.add(trail);

  // a line of ink to the locked item, when it is some way off
  const line = strip(28, inkMaterial(0));

  // the circle around the locked item, drawn clockwise from the top
  const RING = 72;
  const ringMat = new THREE.MeshBasicMaterial({ map: texCircle, color: 0xc01f25, transparent: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false });
  const ringGeo = new THREE.RingGeometry(0.76, 1, RING, 1, Math.PI / 2, Math.PI * 2);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.visible = false;
  let drawn = 0;
  const drawnAt = new THREE.Vector3();
  group.add(ring);

  // burst
  const B = 280;
  const uPos = new Float32Array(B * 3), uVel = new Float32Array(B * 3), uLife = new Float32Array(B), uCol = new Float32Array(B * 4);
  for (let i = 0; i < B; i++) uPos[i * 3 + 1] = -999;
  const burstGeo = new THREE.BufferGeometry();
  burstGeo.setAttribute('position', new THREE.BufferAttribute(uPos, 3));
  burstGeo.setAttribute('color', new THREE.BufferAttribute(uCol, 4));
  const burst = new THREE.Points(burstGeo, new THREE.PointsMaterial({ size: 0.24, map: tex4, vertexColors: true, transparent: true, opacity: 0.98, blending: NORMAL, depthWrite: false, toneMapped: false }));
  burst.frustumCulled = false;
  group.add(burst);

  const cur = new THREE.Vector3(0, 0, 6.2), prev = new THREE.Vector3(0, 0, 6.2);
  const ctrl = new THREE.Vector3(), p = new THREE.Vector3(), p2 = new THREE.Vector3(), tan = new THREE.Vector3(), toCam = new THREE.Vector3(), side = new THREE.Vector3();
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3());
  const cSpark = new THREE.Color(0xe9962a), cRed = new THREE.Color(0xd2302c), cYellow = new THREE.Color(0xf2b84a), cTmp = new THREE.Color();
  let burstAlive = false, shown = false;
  group.traverse((o) => (o.renderOrder = 9)); // above the icons and the calligraphy
  head.renderOrder = 10;

  function emitTrail(at, n) {
    for (let k = 0; k < n; k++) {
      const i = tNext;
      tNext = (tNext + 1) % T;
      tPos[i * 3] = at.x + (Math.random() - 0.5) * 0.1;
      tPos[i * 3 + 1] = at.y + (Math.random() - 0.5) * 0.1;
      tPos[i * 3 + 2] = at.z + (Math.random() - 0.5) * 0.1;
      tVel[i * 3] = (Math.random() - 0.5) * 0.65;
      tVel[i * 3 + 1] = (Math.random() - 0.25) * 0.52;
      tVel[i * 3 + 2] = (Math.random() - 0.5) * 0.5;
      tMax[i] = 0.55 + Math.random() * 0.55;
      tLife[i] = tMax[i];
    }
  }

  return {
    group,
    /** Little firework of paper scraps where an item was opened. */
    burstAt(at) {
      for (let i = 0; i < B; i++) {
        uPos[i * 3] = at.x + (Math.random() - 0.5) * 0.15;
        uPos[i * 3 + 1] = at.y + (Math.random() - 0.5) * 0.15;
        uPos[i * 3 + 2] = at.z + (Math.random() - 0.5) * 0.15;
        const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1), sp = (i < 170 ? 1.5 : 0.7) + Math.random() * 2.5;
        uVel[i * 3] = Math.sin(ph) * Math.cos(th) * sp;
        uVel[i * 3 + 1] = Math.cos(ph) * sp + 0.9;
        uVel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * sp;
        uLife[i] = 1.05 + Math.random() * 0.85;
        const cc = Math.random() < 0.2 ? cYellow : Math.random() < 0.5 ? cSpark : cRed;
        uCol.set([cc.r, cc.g, cc.b, 1], i * 4);
      }
      burstGeo.attributes.color.needsUpdate = true;
      burstAlive = true;
    },
    /**
     * @param wandPos world position of the tip (or null = hidden)
     * @param lockPos world position of the locked item (or null)
     * @param camera the stroke, the line and the circle face it
     * @param lockSize radius of the circle around the locked item
     * @param lineK 0…1 visibility of the line (fades out when tip and item overlap on screen)
     * @param fresh the locked item changed: draw a new circle
     */
    update(dt, time, wandPos, lockPos, camera, lockSize, lineK, fresh) {
      const show = !!wandPos, camPos = camera.position;
      head.visible = show;
      if (show) {
        if (!shown) {
          cur.copy(wandPos);
          marks.length = 0;
        }
        prev.copy(cur);
        cur.copy(wandPos);
        head.position.copy(cur);
        // the brush leans away from the way it is pulled
        const vx = (cur.x - prev.x) / Math.max(dt, 1e-3), speed = cur.distanceTo(prev) / Math.max(dt, 1e-3);
        lean = lerp(lean, -0.62 + clamp(vx * 0.035, -0.4, 0.4), Math.min(1, dt * 9));
        head.material.rotation = lean + Math.sin(time * 1.7) * 0.02;
        if (!marks.length || marks[0].at.distanceTo(cur) > 0.03) marks.unshift({ at: cur.clone(), life: DRY });
        if (speed > 3 && Math.random() < dt * 25) emitTrail(cur, 1);
      }
      shown = show;

      for (const m of marks) m.life -= dt;
      while (marks.length && (marks[marks.length - 1].life <= 0 || marks.length > 60)) marks.pop();
      stroke.mesh.visible = marks.length > 2;
      if (stroke.mesh.visible) {
        const n = marks.length - 1;
        path.points = marks.map((m) => m.at);
        const wet = (u) => {
          const x = u * n, i = Math.min(n - 1, Math.floor(x));
          return Math.max(0, lerp(marks[i].life, marks[i + 1].life, x - i) / DRY);
        };
        stroke.shape((u, out) => path.getPoint(u, out), (u) => 0.028 * Math.pow(wet(u), 0.8) * Math.min(1, 0.3 + u * 5) * (1 - u * u * u), camPos);
      }

      for (let i = 0; i < T; i++) {
        if (tLife[i] > 0) {
          tLife[i] -= dt;
          const k = Math.max(0, tLife[i] / tMax[i]);
          tPos[i * 3] += tVel[i * 3] * dt;
          tPos[i * 3 + 1] += tVel[i * 3 + 1] * dt - 0.26 * dt;
          tPos[i * 3 + 2] += tVel[i * 3 + 2] * dt;
          cTmp.lerpColors(cSpark, cYellow, k);
          tCol.set([cTmp.r, cTmp.g, cTmp.b, k], i * 4); // fades out
        } else tPos[i * 3 + 1] = -999;
      }
      trailGeo.attributes.position.needsUpdate = true;
      trailGeo.attributes.color.needsUpdate = true;

      const lm = line.mesh.material;
      lm.opacity = lerp(lm.opacity, show && lockPos ? 0.85 * lineK : 0, Math.min(1, dt * 14));
      line.mesh.visible = lm.opacity > 0.01 && show && !!lockPos && cur.distanceTo(lockPos) > 0.05;
      if (line.mesh.visible) {
        curve.v0.copy(cur);
        curve.v1.addVectors(cur, lockPos).multiplyScalar(0.5);
        curve.v1.y += 0.4 + Math.sin(time * 2) * 0.05;
        curve.v2.copy(lockPos);
        line.shape((u, out) => curve.getPoint(u, out), (u) => lerp(0.05, 0.015, u), camPos);
      }

      if (fresh) drawn = 0;
      if (lockPos) {
        drawn = Math.min(1, drawn + dt / 0.38);
        drawnAt.copy(lockPos);
        ring.scale.setScalar(lockSize);
      }
      ringMat.opacity = lockPos ? 0.95 : lerp(ringMat.opacity, 0, Math.min(1, dt * 10));
      ring.visible = ringMat.opacity > 0.02 && drawn > 0;
      if (ring.visible) {
        ring.position.copy(drawnAt);
        ring.quaternion.copy(camera.quaternion);
        const part = Math.ceil(smooth(drawn) * RING);
        ringGeo.setDrawRange((RING - part) * 6, part * 6); // the ring is built anticlockwise
      }

      if (burstAlive) {
        let alive = false;
        for (let i = 0; i < B; i++) {
          if (uLife[i] > 0) {
            alive = true;
            uLife[i] -= dt;
            uPos[i * 3] += uVel[i * 3] * dt;
            uPos[i * 3 + 1] += uVel[i * 3 + 1] * dt;
            uPos[i * 3 + 2] += uVel[i * 3 + 2] * dt;
            uVel[i * 3] *= 0.975;
            uVel[i * 3 + 1] = uVel[i * 3 + 1] * 0.975 - 1.1 * dt;
            uVel[i * 3 + 2] *= 0.975;
            uCol[i * 4 + 3] = Math.min(1, Math.max(0, uLife[i] * 2));
          } else uPos[i * 3 + 1] = -999;
        }
        burstGeo.attributes.position.needsUpdate = true;
        burstGeo.attributes.color.needsUpdate = true;
        burstAlive = alive;
      }
    },
    dispose() {
      [tex4, texInk, texBrush, texCircle].forEach((x) => x.dispose());
    },
  };
}
