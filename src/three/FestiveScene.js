/**
 * FestiveScene — the Lunar New Year firework, with every wish flying in it as a polaroid.
 *
 *  - Intro: at night a string of firecrackers burns from the bottom up. The last cracker falls down
 *    and turns into a firework tube; it goes off, the sky lights up like a New Year poster, and
 *    paper-cut icons, the polaroids and "贺新年" shoot out of it.
 *  - Scatter ("cosmos"): the firework drifts apart over the whole screen, polaroids orbit around.
 *  - A writing brush (毛笔) follows the mouse / the index finger and magnetically locks onto the nearest
 *    polaroid (ribbon + reticle); click / pinch opens it.
 *  - Focus: the opened polaroid flies in front of the camera (the UI shows the letter beside it)
 *    while the sky turns deep red.
 *  - Input: mouse aim + click, drag / swipe to spin (with inertia), wheel / pinch to zoom.
 *
 * Public API (used by FireworkView.vue): setWishes, focus, clearFocus, setScattered, scattered,
 * playOpening, hurryIntro, introActive, setAim, releaseAim, addSpin, lockedIndex, openLocked,
 * setGestureVelocity, pickNearestToScreenPoint, pickNearestToCenter, setLowSpec, dispose.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { focusLayout } from './focusLayout.js';
import { frameOf } from '../frames.js';
import { createFestive, createWand, createBackdrop, sceneCounts, bouquetPoint, MOUTH, TEXT } from './festiveParts.js';
import { sfx } from '../sfx.js';

const { clamp, lerp, degToRad } = THREE.MathUtils;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const CARD_ASPECT = 512 / 672;
const CAPTION_FONT = '"Noto Serif SC", "Noto Serif Thai", "Songti SC", Georgia, serif';
const FOCUS_RES = { w: 1024, h: 1344 }; // an opened polaroid is drawn sharp even on 3x phone screens
const smooth = (x) => x * x * (3 - 2 * x);
const easeOut3 = (x) => 1 - Math.pow(1 - x, 3);

export class FestiveScene {
  /**
   * @param {HTMLElement} container
   * @param {{ onItemClick?: (i:number)=>void, onBackgroundClick?: ()=>void, onHover?: (info:{index:number,x:number,y:number}|null)=>void, onFps?: (fps:number)=>void, onSky?: (day:boolean)=>void }} callbacks
   * @param {{ lowSpec?: boolean }} options
   */
  constructor(container, callbacks = {}, options = {}) {
    this.container = container;
    this.cb = callbacks;
    this.lowSpec = !!options.lowSpec;
    this.isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth <= 820;
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.items = [];
    this.wishes = [];
    this._loadQueue = [];
    this._drawQueue = []; // loaded photos waiting to be painted, one per frame
    this._loading = 0;
    this._disposed = false;
    this._fps = { frames: 0, since: performance.now() };
    this._lastRenderAt = 0;

    this._initRenderer();
    this._initScene();
    this._initState();
    this._bindEvents();
    this._resize();
    this.renderer.setAnimationLoop(this._tick);
  }

  /* ================================================================ setup */
  _initRenderer() {
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.94;
    r.setClearColor(0x14060a, 1);
    Object.assign(r.domElement.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none' });
    this.container.appendChild(r.domElement);
    this.renderer = r;
    this.camera = new THREE.PerspectiveCamera(45, 1.6, 0.1, 120);
    this.camera.position.set(0, 0.2, 18);
  }

  _initScene() {
    const scene = new THREE.Scene();
    this.scene = scene;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    scene.environment = this.envTarget.texture;

    this.backdrop = createBackdrop();
    scene.add(this.backdrop);

    scene.add(new THREE.HemisphereLight(0xfff0e0, 0x7a2a18, 0.9));
    const front = new THREE.PointLight(0xfff1d6, 2.6, 14);
    front.position.set(0.8, 1.4, 9.6);
    scene.add(front);

    // the polaroids: children of the spinning bouquet group
    this.itemGroup = new THREE.Group();
    this._buildFestive();

    this.wand = createWand();
    scene.add(this.wand.group);

    // a focused polaroid is drawn last, on top, without bloom, in its own soft light
    this.focusScene = new THREE.Scene();
    this.focusScene.environment = this.envTarget.texture;
    this.focusScene.add(new THREE.AmbientLight(0xffffff, 1.3));
    const fl = new THREE.DirectionalLight(0xfff1dc, 0.9);
    fl.position.set(3, 6, 8);
    this.focusScene.add(fl);
  }

  _level() {
    return this.lowSpec ? 'low' : this.isMobile ? 'mobile' : 'high';
  }

  /** (Re)build the firework for the current quality level; polaroids move over. */
  _buildFestive() {
    const old = this.festive;
    const next = createFestive(sceneCounts(this._level()), this._pixelRatio(), (cue) => sfx[cue]?.());
    next.bouquetGroup.add(this.itemGroup); // move the polaroids over before the old one is disposed
    this.scene.add(next.root);
    if (old) {
      next.bouquetGroup.rotation.y = old.bouquetGroup.rotation.y;
      if (old.started) next.play('skip');
      this.scene.remove(old.root);
      disposeTree(old.root);
      old.dispose();
    }
    this.festive = next;
    // compile shaders and upload textures while the title is showing, not at the moment of the launch
    next.ready.then(() => {
      if (this._disposed || this.festive !== next) return;
      next.textures.forEach((t) => this.renderer.initTexture(t));
      this.renderer.compile(this.scene, this.camera);
    });
  }

  _initState() {
    this.scatterTarget = 0;
    this.focusIndex = -1;
    this.focusDim = 0;
    this.time = 0;
    this.lastFrame = performance.now();
    this.zoom = 0;
    this.zoomTarget = 0;
    this.spread = 1;
    this._day = false;
    this.camRig = { z: 18, lookY: 0.12, baseY: 0.2 };
    // aiming (mouse or hand): NDC + where it came from
    this.aim = { x: 0, y: 0, on: false, source: 'mouse', freeze: false };
    this.lock = { index: -1, candidate: -1, candidateFor: 0, last: -1, until: 0 };
    this.lastLockSound = -1;
    this.lastWandPos = new THREE.Vector3();
    this.pointers = new Map();
    this.drag = null;
    this.pinch = null;
    this.gestureVel = 0;
    this._hoverSent = null;
  }

  /* ================================================================ items */
  /**
   * Put the wishes into the firework as polaroids. Newest first = highest.
   * @param {Array<{_id:string, nickname:string, photo?:{src:string}, createdAt:string}>} wishes
   */
  setWishes(wishes) {
    const keep = this.focusIndex >= 0 ? this.items[this.focusIndex]?.id : null;
    this._clearItems();
    this.wishes = wishes;
    const n = wishes.length;
    if (!n) return;

    // card size follows the count so the firework never gets crowded
    const width = clamp(Math.sqrt(7.6 / n), 0.22, 0.66);
    const height = width / CARD_ASPECT;
    const texScale = n <= 40 ? 1 : n <= 150 ? 0.5 : 0.375;
    const rand = (i) => ((Math.sin(i * 12.9898 + 4.1414) * 43758.5453) % 1 + 1) % 1;
    const cosmosScale = clamp(0.62 / width, 1.15, 2.2);
    const shells = n <= 12 ? 2 : n <= 40 ? 3 : 5;
    const H0 = 0.1, H1 = 0.95; // lowest and highest polaroid in the bouquet

    wishes.forEach((wish, i) => {
      const f = (i + 0.5) / n;
      const h = H1 - (H1 - H0) * f;
      const angle = i * GOLDEN + 0.6 + (rand(i) - 0.5) * 0.3;
      const homeBase = bouquetPoint(h, angle, 0.9 + rand(i + 9) * 0.16);
      const home = homeBase.clone();

      // orbit position in the scattered "cosmos": an even (Fibonacci) spread over a flattened sphere
      const fy = 1 - ((i + 0.5) / n) * 2;
      const ring = Math.sqrt(1 - fy * fy), ca = i * GOLDEN + 0.4;
      const cr = 4.1 + (i % shells) * (n <= 12 ? 0.55 : 0.4) + rand(i + 2) * 0.35;
      const cosmos = new THREE.Vector3(Math.cos(ca) * ring * cr, fy * cr * 0.62 + 0.35, Math.sin(ca) * ring * cr);

      const item = this._createCard(wish, i, width, height, texScale);
      Object.assign(item, {
        index: i,
        height,
        homeBase,
        home,                 // homeBase widened to the screen (see _applySpread)
        tilt: (rand(i + 5) - 0.5) * 0.5,
        cosmos,
        cosmosScale,
        phase: i * 1.25,
        delay: (1 - h) * 0.35 + rand(i + 1) * 0.15, // lower cards leave a little later
        k: 0,                 // 0 in the bouquet … 1 in the cosmos
        s: 1, lockS: 1, fw: 0, f: 1, vis: 1, inFocus: false,
      });
      item.obj.position.copy(home);
      this.itemGroup.add(item.obj);
      this.items.push(item);
    });
    this._applySpread();
    this._pumpLoads();
    this.focusIndex = keep ? this.items.findIndex((it) => it.id === keep) : -1;
  }

  /** Wide screens get a wider firework: stretch the resting places sideways. */
  _applySpread() {
    this.festive.setSpread(this.spread);
    for (const it of this.items) it.home.set(it.homeBase.x * this.spread, it.homeBase.y, it.homeBase.z * this.spread);
  }

  _createCard(wish, i, w, h, texScale) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(512 * texScale);
    canvas.height = Math.round(672 * texScale);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const sideMat = new THREE.MeshStandardMaterial({ ...frameOf(wish.frame).edge, envMapIntensity: 0.8, transparent: true });
    const faceMat = new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false });
    const geometry = new THREE.BoxGeometry(w, h, w * 0.03);
    geometry.clearGroups();
    geometry.addGroup(0, 24, 0); // edges
    geometry.addGroup(24, 12, 1); // front + back
    const mesh = new THREE.Mesh(geometry, [sideMat, faceMat]);
    mesh.userData.itemIndex = i;
    const item = { id: wish._id, wish, index: i, obj: mesh, width: w, canvas, texture, faceMat, sideMat, hiTexture: null };
    this._drawCard(item, null);
    if (wish.photo?.src) this._loadQueue.push(item);
    return item;
  }

  /** Paint the polaroid: frame in the wish's colour (gold / red / black), photo window, caption and number. */
  _drawCard(item, img, canvas = item.canvas) {
    const ctx = canvas.getContext('2d');
    const k = canvas.width / 512;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const frame = frameOf(item.wish.frame);
    const grad = ctx.createLinearGradient(0, 0, 512, 672);
    for (const [o, c] of frame.stops) grad.addColorStop(o, c);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 672);
    // fine horizontal brushing + a little sparkle grain
    for (let y = 0; y < 672; y += 3) {
      ctx.fillStyle = `rgba(${y % 2 ? '255, 246, 214' : '120, 84, 24'}, ${0.04 + ((y * 37) % 11) / 220})`;
      ctx.fillRect(0, y, 512, 1);
    }
    ctx.fillStyle = frame.sparkle;
    for (let h = 0; h < 260; h++) ctx.fillRect((h * 7919) % 512, (h * 6271) % 672, 2, 2);
    // bevelled outer edge
    ctx.lineWidth = 6;
    ctx.strokeStyle = frame.bevel;
    ctx.strokeRect(3, 3, 506, 666);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(110, 76, 20, 0.45)';
    ctx.strokeRect(7, 7, 498, 658);
    // photo window, sunk into the foil
    ctx.fillStyle = '#4a1512';
    ctx.fillRect(36, 36, 440, 412);
    if (img) {
      const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      const cw = Math.min(w, (h * 440) / 412), ch = (cw * 412) / 440;
      ctx.drawImage(img, (w - cw) / 2, (h - ch) / 2, cw, ch, 36, 36, 440, 412);
      const v = ctx.createRadialGradient(256, 242, 140, 256, 242, 320);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(40,8,6,0.2)');
      ctx.fillStyle = v;
      ctx.fillRect(36, 36, 440, 412);
    } else {
      ctx.fillStyle = 'rgba(245, 215, 142, 0.5)';
      ctx.font = '64px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✦', 256, 242);
    }
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(96, 64, 14, 0.7)';
    ctx.strokeRect(34, 34, 444, 416);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 240, 196, 0.8)';
    ctx.strokeRect(31, 31, 450, 422);
    const { wish } = item;
    ctx.fillStyle = frame.ink;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    // long names get a smaller font instead of being squeezed
    const NAME_PX = 36;
    ctx.font = `${NAME_PX}px ${CAPTION_FONT}`;
    const nameW = ctx.measureText(wish.nickname || '').width;
    const nameSize = nameW > 432 ? Math.max(22, Math.floor((NAME_PX * 432) / nameW)) : NAME_PX;
    ctx.font = `${nameSize}px ${CAPTION_FONT}`;
    ctx.fillText(wish.nickname || '', 40, 532, 432);
    ctx.fillStyle = frame.sub;
    ctx.font = '600 17px system-ui, sans-serif';
    const d = wish.createdAt ? new Date(wish.createdAt) : null;
    const date = d && !isNaN(d) ? ` · ${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}` : '';
    ctx.fillText(`NO. ${String(item.index + 1).padStart(2, '0')}${date}`, 40, 588);
    ctx.fillStyle = frame.star;
    ctx.fillText('✦', 450, 588);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    (canvas === item.canvas ? item.texture : item.hiTexture).needsUpdate = true;
  }

  _loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => (img.decode?.() ?? Promise.resolve()).catch(() => {}).then(() => resolve(img)); // decoded off the main thread
      img.onerror = reject;
      img.src = src;
    });
  }

  /** Load photos a few at a time, top of the firework first. */
  _pumpLoads() {
    while (this._loading < 4 && this._loadQueue.length) {
      const item = this._loadQueue.shift();
      if (item.disposed) continue;
      this._loading++;
      const fonts = document.fonts?.load(`46px ${CAPTION_FONT}`).catch(() => {}) ?? Promise.resolve();
      Promise.all([this._loadImage(item.wish.photo.src), fonts])
        .then(([img]) => {
          if (item.disposed) return;
          item.img = img;
          this._drawQueue.push(item);
        })
        .catch(() => {})
        .finally(() => {
          this._loading--;
          if (!this._disposed) this._pumpLoads();
        });
    }
  }

  /** Paint one loaded photo per frame, so many wishes arriving together never stall the animation. */
  _paintNext() {
    const item = this._drawQueue.shift();
    if (!item || item.disposed) return;
    this._drawCard(item, item.img);
    if (item.hiTexture) this._drawCard(item, item.img, item.hiTexture.image);
  }

  /** A focused polaroid gets a full-resolution face; dropped again when it returns. */
  _setHiRes(item, on) {
    if (!!item.hiTexture === on) return;
    if (on) {
      if (item.canvas.width >= FOCUS_RES.w) return;
      const c = document.createElement('canvas');
      c.width = FOCUS_RES.w;
      c.height = FOCUS_RES.h;
      item.hiTexture = new THREE.CanvasTexture(c);
      item.hiTexture.colorSpace = THREE.SRGBColorSpace;
      item.hiTexture.anisotropy = 8;
      this._drawCard(item, item.img || null, c);
      item.faceMat.map = item.hiTexture;
    } else {
      item.faceMat.map = item.texture;
      item.hiTexture.dispose();
      item.hiTexture = null;
    }
  }

  _clearItems() {
    for (const it of this.items) {
      it.disposed = true;
      it.obj.parent?.remove(it.obj);
      it.obj.geometry.dispose();
      it.texture.dispose();
      it.hiTexture?.dispose();
      it.faceMat.dispose();
      it.sideMat.dispose();
    }
    this.items = [];
    this._loadQueue = [];
    this.focusIndex = -1;
    this.lock.index = this.lock.last = this.lock.candidate = -1;
    this._sendHover(null);
  }

  /* ================================================================ public API */
  /** Fly item `index` in front of the camera (-1 = back to the firework). */
  focus(index) {
    const next = index >= 0 && index < this.items.length ? index : -1;
    if (next >= 0 && next !== this.focusIndex) {
      const it = this.items[next];
      this.wand.burstAt(it.obj.getWorldPosition(new THREE.Vector3()));
    }
    this.focusIndex = next;
    this._sendHover(null);
  }
  clearFocus() {
    this.focus(-1);
  }
  /** true = the firework drifts apart with the polaroids orbiting, false = gather it back. */
  setScattered(on) {
    const v = on ? 1 : 0;
    if (v === this.scatterTarget) return;
    this.scatterTarget = v;
    if (on) this.festive.addSpin(1.1);
  }
  get scattered() {
    return this.scatterTarget === 1;
  }
  /** The opening: 'full' = firecrackers first, 'launch' = straight to the firework. */
  playOpening(mode = 'full') {
    if (this.festive.started) return;
    this.festive.play(this.reduceMotion.matches ? 'skip' : mode);
  }
  /** Skip the rest of the firecrackers and launch now. */
  hurryIntro() {
    this.festive.hurry();
  }
  get introActive() {
    return !this.festive.started || this.festive.intro().active;
  }
  /**
   * Aim from the hand tracker: NDC point (x right, y up) or null when no hand is visible.
   * freeze = keep the current lock (the hand is about to pinch).
   */
  setAim(ndc, { freeze = false } = {}) {
    if (!ndc) {
      if (this.aim.source === 'hand') this.aim.on = false;
      return;
    }
    Object.assign(this.aim, { x: ndc.x, y: ndc.y, on: true, source: 'hand', freeze });
  }
  /** Hand tracking ended: the mouse takes over again. */
  releaseAim() {
    if (this.aim.source === 'hand') Object.assign(this.aim, { on: false, source: 'mouse', freeze: false });
  }
  /** Add a spin impulse (rad/s), e.g. from a palm swipe. */
  addSpin(v) {
    if (this.focusIndex < 0) this.festive.addSpin(v);
  }
  /** Older gesture API: palm velocity (screen-widths / s) → spin. */
  setGestureVelocity(v) {
    this.gestureVel = this.focusIndex >= 0 ? 0 : clamp(v * 2.2, -3.2, 3.2);
  }
  /** The polaroid the wand is locked onto (-1 = none). */
  get lockedIndex() {
    return this.lock.index;
  }
  /** Opens the locked polaroid (via onItemClick). Returns its index or -1. */
  openLocked() {
    const L = this.lock;
    const i = L.index >= 0 ? L.index : performance.now() < L.until ? L.last : -1;
    if (i >= 0) this.cb.onItemClick?.(i);
    return i;
  }
  /**
   * Item nearest to a screen point (NDC), on the visible side of the firework.
   * @returns {number} index or -1
   */
  pickNearestToScreenPoint(ndcX = 0, ndcY = 0, maxPixels = Infinity) {
    const { width, height } = this._size;
    const best = this._nearest(ndcX, ndcY, (px) => px <= maxPixels, width, height, true);
    return best;
  }
  pickNearestToCenter() {
    return this.pickNearestToScreenPoint(0, 0, Math.min(this._size.width, this._size.height) * 0.34);
  }
  /** Low-spec mode: fewer icons and particles, lower resolution, ~30 fps. */
  setLowSpec(on) {
    on = !!on;
    if (on === this.lowSpec) return;
    this.lowSpec = on;
    this._buildFestive();
    this._resize();
    this._fps = { frames: 0, since: performance.now() };
  }

  /* ================================================================ picking + lock */
  _v = {
    a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(),
    q: new THREE.Quaternion(), q2: new THREE.Quaternion(), qt: new THREE.Quaternion(), qti: new THREE.Quaternion(),
    m: new THREE.Matrix4(), up: new THREE.Vector3(0, 1, 0), fwd: new THREE.Vector3(), right: new THREE.Vector3(), camUp: new THREE.Vector3(),
    e: new THREE.Euler(), o: new THREE.Object3D(), e2: new THREE.Vector3(), e3: new THREE.Vector3(),
  };

  /** Is this card on the camera's side of the bouquet (or out in the cosmos)? */
  _facing(it, world) {
    if (it.k > 0.5) return true;
    const v = this._v;
    v.c.set(world.x, 0, world.z);
    if (v.c.lengthSq() < 1e-6) return true;
    v.c.normalize();
    v.d.subVectors(this.camera.position, world).setY(0).normalize();
    return v.c.dot(v.d) > 0.12;
  }

  /** Nearest visible card to an NDC point; `accept(px, ndcDist)` filters. */
  _nearest(x, y, accept, width = this._size.width, height = this._size.height, pixels = false) {
    const v = this._v;
    let best = -1, bestD = Infinity;
    for (const it of this.items) {
      if (!it.obj.visible || it.vis < 0.15 || it.index === this.focusIndex) continue;
      it.obj.getWorldPosition(v.a);
      if (!this._facing(it, v.a)) continue;
      v.b.copy(v.a).project(this.camera);
      if (v.b.z > 1 || Math.abs(v.b.x) > 1.05 || Math.abs(v.b.y) > 1.05) continue;
      const nd = Math.hypot(v.b.x - x, v.b.y - y);
      const px = Math.hypot(((v.b.x - x) * width) / 2, ((v.b.y - y) * height) / 2);
      if (!accept(px, nd)) continue;
      const d = pixels ? px : nd;
      if (d < bestD) {
        bestD = d;
        best = it.index;
      }
    }
    return best;
  }

  _raycast(ndcX, ndcY) {
    if (!this.items.length) return -1;
    this.raycaster ??= new THREE.Raycaster();
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const targets = this.items.filter((it) => it.obj.visible && it.vis > 0.15 && it.index !== this.focusIndex).map((it) => it.obj);
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length) return hits[0].object.userData.itemIndex;
    return -1;
  }

  /**
   * Magnetic lock. Mouse: the card under the cursor or within ~60 px. Hand: the nearest card
   * within a generous radius, with a short switch delay and a 2.2 s hold so a shaky hand keeps it.
   */
  _updateLock(dt, now, introActive) {
    const L = this.lock;
    const canAim = this.aim.on && this.focusIndex < 0 && !introActive && this.items.length;
    if (!canAim) {
      L.index = -1;
      L.candidate = -1;
      return;
    }
    if (this.aim.source === 'mouse') {
      let idx = this._raycast(this.aim.x, this.aim.y);
      if (idx < 0) idx = this._nearest(this.aim.x, this.aim.y, (px) => px < (this.scattered ? 80 : 56), undefined, undefined, true);
      L.index = idx;
      if (idx >= 0) {
        L.last = idx;
        L.until = now + 250;
      }
      return;
    }
    if (this.aim.freeze && L.last >= 0) {
      L.index = L.last;
      L.until = now + 2200;
      return;
    }
    const radius = this.scattered ? 0.58 : 0.36;
    const near = this._nearest(this.aim.x, this.aim.y, (_, nd) => nd < radius);
    if (near >= 0) {
      if (L.last < 0 || near === L.last) {
        L.index = L.last = near;
        L.until = now + 2200;
        L.candidate = -1;
      } else if (L.candidate === near) {
        L.candidateFor += dt;
        if (L.candidateFor >= 0.18) {
          L.index = L.last = near;
          L.until = now + 2200;
          L.candidate = -1;
        } else L.index = L.last;
      } else {
        L.candidate = near;
        L.candidateFor = 0;
        L.index = L.last;
      }
    } else if (L.last >= 0 && now < L.until) {
      L.index = L.last;
    } else {
      L.index = L.last = L.candidate = -1;
    }
  }

  _sendHover(info) {
    const prev = this._hoverSent;
    if (!info && !prev) return;
    if (info && prev && info.index === prev.index && Math.abs(info.x - prev.x) < 0.5 && Math.abs(info.y - prev.y) < 0.5) return;
    this._hoverSent = info;
    this.cb.onHover?.(info);
  }

  /* ================================================================ input */
  _bindEvents() {
    const el = this.renderer.domElement;
    this._onDown = (e) => {
      sfx.unlock();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      el.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.drag = { x: e.clientX, y: e.clientY, lastX: e.clientX, moved: 0, type: e.pointerType };
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoomTarget };
        if (this.drag) this.drag.moved = Infinity; // two fingers never count as a tap
      }
    };
    this._onMove = (e) => {
      if (e.pointerType === 'mouse' && this.aim.source !== 'hand') {
        const n = this._ndc(e);
        Object.assign(this.aim, { x: n.x, y: n.y, on: true, source: 'mouse', freeze: false });
      }
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2 && this.pinch) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);
        this.zoomTarget = clamp(this.pinch.zoom + Math.log(this.pinch.d / d) * 0.6, -0.32, 0.5);
        return;
      }
      const d = this.drag;
      if (!d) return;
      const dx = e.clientX - d.lastX;
      d.moved += Math.abs(dx); // horizontal travel decides tap vs swipe
      d.lastX = e.clientX;
      if (this.focusIndex >= 0) return;
      const touch = d.type !== 'mouse';
      if (!touch) this.festive.addSpin(dx * 0.032);
      else if (d.moved > 10) this.festive.addSpin(dx * 0.036);
    };
    this._onUp = (e) => {
      const d = this.drag;
      const wasTap = d && this.pointers.size === 1 && d.moved < (d.type === 'mouse' ? 8 : 14) && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 16;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size === 0) this.drag = null;
      if (wasTap && e.type === 'pointerup') this._click(e);
    };
    this._onLeave = (e) => {
      if (e.pointerType === 'mouse' && this.aim.source === 'mouse') this.aim.on = false;
    };
    this._onWheel = (e) => {
      e.preventDefault();
      this.zoomTarget = clamp(this.zoomTarget + clamp(e.deltaY, -120, 120) * 0.0012, -0.32, 0.5);
    };
    this._onKeyUnlock = () => sfx.unlock();
    el.addEventListener('pointerdown', this._onDown);
    el.addEventListener('pointermove', this._onMove);
    el.addEventListener('pointerup', this._onUp);
    el.addEventListener('pointercancel', this._onUp);
    el.addEventListener('pointerleave', this._onLeave);
    el.addEventListener('wheel', this._onWheel, { passive: false });
    window.addEventListener('keydown', this._onKeyUnlock, { once: true });

    this._onContextLost = (e) => {
      e.preventDefault();
      this.renderer.setAnimationLoop(null);
    };
    this._onContextRestored = () => {
      this.lastFrame = performance.now();
      this.renderer.setAnimationLoop(this._tick);
    };
    el.addEventListener('webglcontextlost', this._onContextLost);
    el.addEventListener('webglcontextrestored', this._onContextRestored);
    this._resizeObserver = new ResizeObserver(() => this._resize());
    this._resizeObserver.observe(this.container);
  }

  _ndc(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
  }

  _click(e) {
    if (this.focusIndex >= 0) {
      this.cb.onBackgroundClick?.();
      return;
    }
    const n = this._ndc(e);
    let idx;
    if (e.pointerType === 'mouse' && this.aim.source === 'mouse') {
      idx = this.lock.index;
    } else {
      idx = this._raycast(n.x, n.y);
      if (idx < 0) idx = this._nearest(n.x, n.y, (px) => px < 44, undefined, undefined, true); // forgiving radius for fingers
    }
    if (idx >= 0) this.cb.onItemClick?.(idx);
    else this.cb.onBackgroundClick?.();
  }

  _pixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    // while a polaroid is open the dimmed scene costs little, so render sharp enough for the photo
    if (this.focusIndex >= 0) return Math.min(dpr, this.lowSpec ? 2 : 2.5);
    return this.lowSpec ? Math.min(dpr, 1) : Math.min(dpr, this.isMobile ? 1.5 : 2);
  }

  /** Camera distance so the whole firework fits (portrait screens step back further). */
  _frame() {
    const w = this._size.width, h = Math.max(this._size.height, 1), aspect = w / h;
    const portrait = aspect < 0.95, short = !portrait && h <= 520;
    const tanHalf = Math.tan(degToRad(this.camera.fov) / 2), tanHalfW = tanHalf * aspect;
    const needH = short ? 10.4 : portrait ? 10.6 : 11.2, needW = portrait ? 6.9 : 7.6;
    const z = clamp(Math.max(needH / 2 / tanHalf + 2.5, needW / 2 / Math.max(tanHalfW, 0.15) + 2.6), 14.6, 24.5);
    const lookY = portrait ? 0.15 : short ? 0.18 : 0.12;
    this.camRig = { z, lookY, baseY: lookY + 0.08 };
  }

  _resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (!w || !h) return;
    this._size = { width: w, height: h };
    const pr = (this._pr = this._pixelRatio());
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.festive.setPixelRatio(pr);
    this.backdrop.material.uniforms.uAspect.value = w / h;
    this.spread = clamp(w / h / 1.25, 1, 1.42);
    this._applySpread();
    this._frame();
  }

  /* ================================================================ loop */
  _tick = () => {
    const now = performance.now();
    if (this.lowSpec && now - this._lastRenderAt < 1000 / 30 - 4) return;
    this._lastRenderAt = now;
    if (this._pr !== undefined && this._pixelRatio() !== this._pr) this._resize(); // opening / closing a polaroid
    const dt = Math.min((now - this.lastFrame) / 1000, 0.05);
    this.lastFrame = now;
    const animate = !this.reduceMotion.matches;
    this.time += animate ? dt : dt * 0.15;
    const time = this.time;

    const focused = this.focusIndex >= 0;
    this.focusDim = lerp(this.focusDim, focused ? 1 : 0, 1 - Math.pow(0.02, dt));
    this.zoom = lerp(this.zoom, this.zoomTarget, 1 - Math.pow(0.01, dt));

    const intro = this.festive.intro();
    const introActive = this.introActive;
    this._updateLock(dt, now, introActive);
    const L = this.lock;

    // ---- firework: dims while a letter is open, idle spin stops while aiming at something
    if (this.gestureVel) this.festive.addSpin(this.gestureVel * dt * 2.3);
    this.festive.update(dt, time, focused ? 0.38 : 1, !focused && L.index < 0 && animate, this.scatterTarget);
    this.festive.setConfettiOpacity(1 - this.focusDim * 0.6);
    const sky = this.backdrop.material.uniforms;
    sky.uDim.value = this.focusDim;
    sky.uDay.value = this.festive.day;
    sky.uFlash.value = this.festive.flash;
    const day = this.festive.day > 0.45;
    if (day !== this._day) this.cb.onSky?.((this._day = day));

    // ---- camera: framed on the firework, follows the pointer a little
    const cam = this.camera;
    const rig = this.camRig;
    const follow = !focused && this.aim.on;
    const tx = follow ? this.aim.x * 0.42 : 0;
    const ty = follow ? rig.baseY + this.aim.y * 0.22 : rig.baseY;
    const k = Math.min(1, dt * 2.5);
    cam.position.x = lerp(cam.position.x, tx, k);
    cam.position.y = lerp(cam.position.y, ty, k);
    cam.position.z = lerp(cam.position.z, rig.z * (1 + this.zoom), k);
    const shake = animate ? this.festive.shake ** 2 * 0.16 : 0; // the tube lands / goes off
    cam.lookAt((Math.random() - 0.5) * shake, rig.lookY + (Math.random() - 0.5) * shake, 0);
    cam.updateMatrixWorld();

    this._paintNext();
    this._updateItems(dt, time, intro);

    // ---- wand + lock label
    const v = this._v;
    const showWand = this.aim.on && !focused && !introActive && this.festive.started;
    let wandPos = null, lockPos = null, lockSize = 1;
    const fresh = L.index !== this.lastLockSound;
    if (showWand) {
      wandPos = this._unproject(this.aim.x, this.aim.y, Math.min(6.2, cam.position.z - 5), v.a);
      const speed = wandPos.distanceTo(this.lastWandPos) / Math.max(dt, 1e-3);
      if (speed > 2.6) sfx.sparkle(speed);
      this.lastWandPos.copy(wandPos);
    }
    if (L.index >= 0) {
      const it = this.items[L.index];
      lockPos = it.obj.getWorldPosition(v.c);
      lockSize = it.height * it.s * 0.74;
      if (fresh) sfx.lockOn();
      // label just above the circle
      v.d.copy(lockPos).addScaledVector(v.camUp.set(0, 1, 0), it.height * it.s * 0.8).project(cam);
      this._sendHover({ index: L.index, x: ((v.d.x + 1) / 2) * this._size.width, y: ((1 - v.d.y) / 2) * this._size.height });
    } else this._sendHover(null);
    this.lastLockSound = L.index;
    this.renderer.domElement.style.cursor = focused ? 'default' : L.index >= 0 && this.aim.source === 'mouse' ? 'pointer' : this.drag ? 'grabbing' : 'grab';
    // the line of ink only reads as a line when tip and polaroid are apart on screen
    let lineK = 1;
    if (wandPos && lockPos) {
      const a = v.e2.copy(wandPos).project(cam), b = v.e3.copy(lockPos).project(cam);
      const px = Math.hypot(((a.x - b.x) * this._size.width) / 2, ((a.y - b.y) * this._size.height) / 2);
      lineK = clamp((px - 40) / 110, 0, 1);
    }
    this.wand.update(dt, time, wandPos, lockPos, cam, lockSize, lineK, fresh);

    // ---- render
    this.renderer.render(this.scene, cam);
    if (this.focusScene.children.length > 2) {
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.renderer.render(this.focusScene, cam);
      this.renderer.autoClear = true;
    }
    this._countFps(now);
  };

  /** World point on the plane z = depth under an NDC position. */
  _unproject(x, y, depth, out) {
    const cam = this.camera;
    out.set(x, y, 0.5).unproject(cam).sub(cam.position).normalize();
    const t = (depth - cam.position.z) / (Math.abs(out.z) < 1e-4 ? -1e-4 : out.z);
    return out.multiplyScalar(t).add(cam.position);
  }

  _updateItems(dt, time, intro) {
    if (!this.items.length) return;
    const v = this._v;
    const cam = this.camera;
    const tg = this.festive.bouquetGroup;
    tg.updateMatrixWorld(true);
    tg.getWorldQuaternion(v.qt);
    v.qti.copy(v.qt).invert();
    cam.getWorldDirection(v.fwd);
    v.camUp.set(0, 1, 0).applyQuaternion(cam.quaternion);
    v.right.set(1, 0, 0).applyQuaternion(cam.quaternion);

    // where a focused card goes: wide screens pair it with the letter (shared layout), phones put it high
    const W = window.innerWidth, H = window.innerHeight;
    const layout = focusLayout(W, H);
    const D = 6;
    const halfH = Math.tan(degToRad(cam.fov) * 0.5) * D, halfW = halfH * cam.aspect;
    const focusH = layout ? (layout.itemH / H) * 2 * halfH : halfH * (H < 720 ? 0.48 : 0.54); // phones: above the letter, tilted on the left
    // phones: the card sits on the left, lined up with the letter's left edge below it
    const sheetLeft = (W - Math.min(440, W - 24)) / 2 + 14;
    const cardWpx = (focusH / (2 * halfH)) * H * CARD_ASPECT;
    const itemCx = layout ? layout.itemCx : sheetLeft + cardWpx / 2;
    const focusX = ((itemCx - W / 2) / (W / 2)) * halfW;
    const target = v.d.copy(cam.position).addScaledVector(v.fwd, D).addScaledVector(v.camUp, layout ? halfH * 0.02 : halfH * 0.4).addScaledVector(v.right, focusX);

    const n = this.items.length;
    const introOn = this.festive.started && intro.active;
    const notStarted = !this.festive.started;
    const popEvery = Math.min(0.14, 2 / n);
    const focusIdx = this.focusIndex;
    const scatterGoal = this.scatterTarget;
    const lockIdx = this.lock.index;

    for (const it of this.items) {
      const i = it.index;
      const obj = it.obj;
      const isFocus = focusIdx === i, other = focusIdx >= 0 && !isFocus;

      // ---- where it sits (bouquet ↔ cosmos), before any focus move
      let pop = 1, turn = 0;
      const pos = v.a;
      const q = v.q;
      if (notStarted) {
        pop = 0;
        pos.copy(MOUTH);
      } else if (introOn) {
        // shot out of the tube one after another: up first, then out to its place
        const g = clamp((intro.launch - 0.45 - (n - 1 - i) * popEvery) / 1.2, 0, 1);
        const e = easeOut3(g);
        pop = smooth(Math.min(1, g * 1.8));
        pos.set(it.home.x * e * e, lerp(MOUTH.y, it.home.y, e) + Math.sin(g * Math.PI) * 0.8, it.home.z * e * e);
        it.k = 0;
        turn = (1 - e) * 5 * Math.sign(it.tilt || 1);
      } else {
        // after the intro: each card follows the scatter switch with a small stagger
        const dir = scatterGoal > it.k ? 1 : -1;
        if (it.k !== scatterGoal) {
          it.wait = (it.wait ?? 0) + dt;
          const delay = dir > 0 ? it.delay : 0.5 - it.delay;
          if (it.wait > delay) it.k = clamp(it.k + (dir * dt) / 1.5, 0, 1);
        } else it.wait = 0;
        const e = smooth(it.k);
        pos.copy(it.home);
        pos.y += Math.sin(time * 0.9 + it.phase) * 0.06;
        pos.lerp(v.c.copy(it.cosmos).setY(it.cosmos.y + Math.sin(time * 1.15 + it.phase) * 0.32), e);
        const sw = Math.sin(Math.PI * e) * 1.1 * dir;
        if (sw) {
          const c = Math.cos(sw), s = Math.sin(sw);
          pos.set(pos.x * c - pos.z * s, pos.y, pos.x * s + pos.z * c);
        }
      }
      this._floatQuat(it, pos, time, turn, q);

      // ---- focus blend
      it.fw = lerp(it.fw, isFocus ? 1 : 0, 1 - Math.pow(isFocus ? 0.004 : 0.0025, dt));
      if (!isFocus && it.fw < 0.002) it.fw = 0;
      it.lockS = lerp(it.lockS, lockIdx === i ? 1.36 : 1, Math.min(1, dt * 8));
      const rest = lerp(1, it.cosmosScale, smooth(it.k)) * it.lockS * pop;

      if (it.fw > 0.002) {
        if (!it.inFocus) {
          it.inFocus = true;
          this.itemGroup.remove(obj);
          this.focusScene.add(obj);
          this._setHiRes(it, true);
        }
        const fk = smooth(Math.min(1, it.fw));
        const world = v.b.copy(pos).applyMatrix4(tg.matrixWorld);
        obj.position.copy(world).lerp(target, fk);
        v.m.lookAt(cam.position, obj.position, v.camUp);
        v.q2.setFromRotationMatrix(v.m);
        v.e.set(this.aim.y * -0.06 * it.fw, this.aim.x * 0.1 * it.fw + Math.sin(time * 0.6) * 0.05 * it.fw, layout ? 0 : 0.11 * fk);
        v.q2.multiply(v.o.quaternion.setFromEuler(v.e));
        obj.quaternion.copy(q).premultiply(v.qt).slerp(v.q2, fk);
        it.s = lerp(it.s, lerp(rest, focusH / it.height, fk), 1 - Math.pow(0.003, dt));
        it.f = lerp(it.f, 1, 1 - Math.pow(0.01, dt));
        it.vis = lerp(it.vis, 1, 1 - Math.pow(0.01, dt));
      } else {
        if (it.inFocus) {
          it.inFocus = false;
          this.focusScene.remove(obj);
          this.itemGroup.add(obj);
          this._setHiRes(it, false);
        }
        obj.position.copy(pos);
        obj.quaternion.copy(q);
        it.s = lerp(it.s, other ? rest * 0.8 : rest, 1 - Math.pow(other ? 0.002 : 0.004, dt));
        it.f = lerp(it.f, other ? 0.3 : 0.9, 1 - Math.pow(0.01, dt));
        // in front of the calligraphy a polaroid turns see-through, until the brush locks onto it
        const w = v.b.copy(pos).applyMatrix4(tg.matrixWorld);
        const overText = w.z > 0 && it.k < 0.3 && lockIdx !== i && Math.abs(w.x) < TEXT.halfW + it.width * 0.4 && Math.abs(w.y - TEXT.y) < TEXT.halfH + it.height * 0.3;
        it.vis = lerp(it.vis, other ? 0.35 : overText ? 0.3 : 1, 1 - Math.pow(0.01, dt));
      }
      obj.scale.setScalar(Math.max(it.s, 0.001));
      obj.renderOrder = lockIdx === i ? 5 : 0; // the locked one is drawn over the calligraphy
      obj.visible = it.s > 0.01 && it.vis > 0.02;
      it.faceMat.color.setScalar(it.f);
      it.faceMat.opacity = it.vis;
      it.sideMat.opacity = it.vis;
    }
  }

  /** Orientation (bouquet-local): faces the camera like the icons, a little tilted, tumbling more in the cosmos. */
  _floatQuat(it, localPos, time, turn, out) {
    const v = this._v;
    const world = v.b.copy(localPos).applyMatrix4(this.festive.bouquetGroup.matrixWorld);
    v.m.lookAt(this.camera.position, world, v.up);
    out.setFromRotationMatrix(v.m).premultiply(v.qti);
    const w = 0.5 + it.k * 0.5;
    v.e.set(Math.sin(time * 0.7 + it.phase) * 0.18 * w, Math.sin(time * 0.5 + it.phase) * 0.3 * w, it.tilt + turn + Math.cos(time * 0.6 + it.phase) * 0.15 * w);
    return out.multiply(v.o.quaternion.setFromEuler(v.e));
  }

  /** Reports frames per second once a second (used for automatic low-spec mode). */
  _countFps(now) {
    const f = this._fps;
    f.frames++;
    if (now - f.since >= 1000) {
      const fps = (f.frames * 1000) / (now - f.since);
      f.frames = 0;
      f.since = now;
      if (!document.hidden) this.cb.onFps?.(fps);
    }
  }

  /* ================================================================ teardown */
  dispose() {
    this._disposed = true;
    this.renderer.setAnimationLoop(null);
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this._onDown);
    el.removeEventListener('pointermove', this._onMove);
    el.removeEventListener('pointerup', this._onUp);
    el.removeEventListener('pointercancel', this._onUp);
    el.removeEventListener('pointerleave', this._onLeave);
    el.removeEventListener('wheel', this._onWheel);
    el.removeEventListener('webglcontextlost', this._onContextLost);
    el.removeEventListener('webglcontextrestored', this._onContextRestored);
    window.removeEventListener('keydown', this._onKeyUnlock);
    this._resizeObserver?.disconnect();
    this._clearItems();
    disposeTree(this.scene);
    disposeTree(this.focusScene);
    this.festive.dispose();
    this.wand.dispose();
    this.envTarget.dispose();
    this.renderer.dispose();
    el.remove();
  }
}

function disposeTree(root) {
  root.traverse((obj) => {
    obj.geometry?.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      m.map?.dispose();
      m.dispose();
    }
  });
}
