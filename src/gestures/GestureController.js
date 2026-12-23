/**
 * GestureController — MediaPipe HandLandmarker + a small gesture classifier (up to two hands).
 *
 *  Events (via `on(type, cb)`):
 *   'aim'     { x, y, freeze } | null  every frame — index fingertip as NDC (x right, y up);
 *                                     freeze = fingers are closing for a pinch (keep the lock)
 *   'spin'    { impulse }              open palm swiped left / right → spin impulse (rad/s)
 *   'pinch'   {}                       thumb + index pinched (held briefly) → open the locked polaroid
 *                                     (letter open: click whatever the finger cursor is on)
 *   'fist'    {}                       one fist held ~0.35 s → close the letter / gather the firework
 *   'scatter' {}                       both hands open → scatter the firework
 *   'gather'  {}                       both hands fists → gather it back
 *   'status'  { hands, gesture, fps, cooldown }   UI feedback (throttled)
 *
 *  Robustness: a gesture counts only when it wins 60 % of the last 6 frames; nothing fires during
 *  the first 1.5 s after the camera starts; discrete gestures re-arm only after the hand changes
 *  shape, plus a short cooldown. While a letter is open ('modal' mode) the index finger is a mouse
 *  cursor ('aim'), a pinch clicks and a fist closes; swipes and two-hand gestures are off.
 */
const WASM_BASE = '/mediapipe/wasm'; // self-hosted by scripts/copy-mediapipe-wasm.mjs
const WASM_CDN_FALLBACK = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const DEFAULTS = {
  fingerExtended: 1.54,  // fingertip ↔ wrist distance / palm length above this = extended
  fingerCurled: 1.24,    // … below this (+0.08) = curled
  pinchRatio: 0.44,      // thumb ↔ index tip / palm length
  prePinchRatio: 0.72,
  confirmFrames: 6,
  pinchHold: 0.08,       // seconds
  fistHold: 0.34,
  twoHandHold: 0.22,
  swipeMin: 0.012,       // palm NDC delta per frame
  swipeGain: 19,
  pointerSmooth: 0.25,
  palmSmooth: 0.26,
  warmupMs: 1500,
  cooldownMs: 700,
};

const HAND_LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class GestureController {
  /**
   * @param {{ video: HTMLVideoElement, canvas: HTMLCanvasElement, options?: Partial<typeof DEFAULTS>, lowSpec?: boolean }} cfg
   */
  constructor({ video, canvas, options = {}, lowSpec = false }) {
    this.video = video;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = { ...DEFAULTS, ...options };
    this.lowSpec = lowSpec;
    this.listeners = new Map();
    this.mode = 'browse';
    this.running = false;
    this.landmarker = null;
    this.stream = null;
    this.rafId = 0;
    this.lastVideoTime = -1;
    this.lastDetectAt = 0;
    this.lastTimestamp = 0;
    this._fps = { frames: 0, last: performance.now(), value: 0 };
    this._lastStatusAt = 0;
    this._reset();
  }

  /* ------------------------------------------------------------ events */
  on(type, cb) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(cb);
    return () => this.listeners.get(type)?.delete(cb);
  }
  emit(type, payload) {
    this.listeners.get(type)?.forEach((cb) => cb(payload));
  }

  setLowSpec(on) {
    this.lowSpec = !!on;
    const track = this.stream?.getVideoTracks()[0];
    track?.applyConstraints(this._videoConstraints()).catch(() => {});
  }

  _videoConstraints() {
    return this.lowSpec
      ? { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user', frameRate: { ideal: 15, max: 20 } }
      : { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user', frameRate: { ideal: 30 } };
  }

  /** 'browse' (firework) | 'modal' (a letter is open: finger cursor, pinch = click, fist = close) */
  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.holds = { pinch: 0, fist: 0, open2: 0, fist2: 0 };
    this.armed = { pinch: false, fist: false, two: false }; // the hand must change shape first
  }

  _reset() {
    this.history = [];
    this.confirmed = 'NONE';
    this.pointer = { x: 0, y: 0 };
    this.palm = { x: 0, y: 0 };
    this.holds = { pinch: 0, fist: 0, open2: 0, fist2: 0 };
    this.armed = { pinch: true, fist: true, two: true };
    this.lastDiscreteAt = -Infinity;
    this.lastProcessAt = 0;
    this.warmupUntil = performance.now() + this.opts.warmupMs;
  }

  /* ------------------------------------------------------------ lifecycle */
  async init() {
    if (this.landmarker) return;
    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
    let fileset;
    try {
      fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
    } catch {
      fileset = await FilesetResolver.forVisionTasks(WASM_CDN_FALLBACK);
    }
    const make = (delegate) =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.4,
        minHandPresenceConfidence: 0.4,
        minTrackingConfidence: 0.4,
      });
    try {
      this.landmarker = await make('GPU');
    } catch (e) {
      console.warn('[gesture] GPU delegate unavailable, falling back to CPU', e);
      this.landmarker = await make('CPU');
    }
  }

  async start() {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      const err = new Error('getUserMedia not supported');
      err.code = 'unsupported';
      throw err;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: this._videoConstraints(), audio: false });
    } catch (e) {
      const err = new Error(e.message);
      err.code = e.name === 'NotAllowedError' ? 'denied' : 'camera';
      throw err;
    }
    try {
      await this.init();
    } catch (e) {
      this._stopStream();
      const err = new Error(e.message);
      err.code = 'model';
      throw err;
    }
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play();
    await new Promise((r) => (this.video.readyState >= 2 ? r() : this.video.addEventListener('loadeddata', r, { once: true })));
    this.canvas.width = this.video.videoWidth || 640;
    this.canvas.height = this.video.videoHeight || 480;
    this._reset();
    this.running = true;
    this.lastVideoTime = -1;
    this._loop();
  }

  _stopStream() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this._stopStream();
    if (this.video) this.video.srcObject = null;
    this.ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this._reset();
    this.emit('aim', null);
    this.emit('status', { hands: 0, gesture: 'idle', fps: 0, cooldown: 0 });
  }

  destroy() {
    this.stop();
    this.landmarker?.close();
    this.landmarker = null;
    this.listeners.clear();
  }

  /* ------------------------------------------------------------ main loop */
  _loop = () => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this._loop);
    const v = this.video;
    if (v.readyState < 2 || v.videoWidth === 0 || v.currentTime === this.lastVideoTime) return;
    const now = performance.now();
    if (now - this.lastDetectAt < (this.lowSpec ? 66 : 33)) return;
    this.lastVideoTime = v.currentTime;
    this.lastDetectAt = now;
    const ts = Math.max(Math.round(now), this.lastTimestamp + 1);
    this.lastTimestamp = ts;
    let result;
    try {
      result = this.landmarker.detectForVideo(v, ts);
    } catch (e) {
      console.warn('[gesture] frame skipped', e);
      return;
    }
    this._tickFps(now);
    const hands = result?.landmarks || [];
    this._draw(hands);
    this._process(hands, now);
  };

  _tickFps(now) {
    const f = this._fps;
    f.frames++;
    if (now - f.last >= 1000) {
      f.value = Math.round((f.frames * 1000) / (now - f.last));
      f.frames = 0;
      f.last = now;
    }
  }

  /* ------------------------------------------------------------ drawing (canvas is CSS-mirrored) */
  _draw(hands) {
    const { ctx, canvas } = this;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    hands.forEach((lm, k) => {
      const second = k > 0;
      ctx.save();
      ctx.strokeStyle = second ? 'rgba(92, 230, 208, 0.95)' : 'rgba(255, 224, 144, 0.96)';
      ctx.shadowColor = second ? 'rgba(92, 230, 208, 0.85)' : 'rgba(255, 214, 116, 0.88)';
      ctx.shadowBlur = 10;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      for (const [a, b] of HAND_LINKS) {
        ctx.beginPath();
        ctx.moveTo(lm[a].x * w, lm[a].y * h);
        ctx.lineTo(lm[b].x * w, lm[b].y * h);
        ctx.stroke();
      }
      lm.forEach((p, i) => {
        const tip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20, key = i === 4 || i === 8;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, key ? 6.5 : tip ? 5 : 3.4, 0, Math.PI * 2);
        ctx.fillStyle = key ? '#ffffff' : tip ? '#72f5dc' : '#f8dc92';
        ctx.fill();
      });
      ctx.restore();
    });
  }

  /* ------------------------------------------------------------ classification */
  /** Finger lengths relative to the palm (wrist → middle MCP), so it works at any distance. */
  metrics(lm) {
    const o = this.opts;
    const palm = Math.max(0.05, dist(lm[0], lm[9]));
    const r = [8, 12, 16, 20].map((i) => dist(lm[0], lm[i]) / palm);
    return {
      ratios: r,
      thumbIndex: dist(lm[4], lm[8]) / palm,
      extended: r.filter((x) => x > o.fingerExtended).length,
      curled: r.filter((x) => x < o.fingerCurled + 0.08).length,
    };
  }

  classify(m) {
    if (m.curled >= 4) return 'FIST';
    if (m.thumbIndex < this.opts.pinchRatio && m.curled <= 2) return 'PINCH';
    if (m.extended >= 3) return 'OPEN';
    return 'POINT';
  }

  _confirm(g) {
    const n = this.opts.confirmFrames;
    this.history.push(g);
    if (this.history.length > n) this.history.shift();
    const counts = {};
    for (const x of this.history) counts[x] = (counts[x] || 0) + 1;
    let best = this.confirmed, top = 0;
    for (const [k, c] of Object.entries(counts)) if (c > top) { best = k; top = c; }
    if (top >= Math.ceil(n * 0.6)) this.confirmed = best;
    return this.confirmed;
  }

  _fire(type, now, payload = {}) {
    if (now - this.lastDiscreteAt < this.opts.cooldownMs) return false;
    this.lastDiscreteAt = now;
    this.emit(type, payload);
    return true;
  }

  _process(hands, now) {
    const o = this.opts;
    const dt = Math.min(0.1, (now - (this.lastProcessAt || now)) / 1000) || 0.033;
    this.lastProcessAt = now;
    const warm = now < this.warmupUntil;

    if (!hands.length) {
      this._confirm('NONE');
      this.holds = { pinch: 0, fist: 0, open2: 0, fist2: 0 };
      this.armed = { pinch: true, fist: true, two: true };
      this.emit('aim', null);
      this._status(now, 0, 'idle');
      return;
    }

    // ---- two hands: open both = scatter, fists both = gather
    let both = null;
    if (hands.length >= 2) {
      const a = this.metrics(hands[0]), b = this.metrics(hands[1]);
      if (a.extended >= 3 && b.extended >= 3) both = 'open';
      else if (a.curled >= 3 && b.curled >= 3) both = 'fist';
    }
    this.holds.open2 = both === 'open' ? this.holds.open2 + dt : 0;
    this.holds.fist2 = both === 'fist' ? this.holds.fist2 + dt : 0;
    if (!both) this.armed.two = true;
    if (!warm && this.mode === 'browse' && this.armed.two) {
      if (this.holds.open2 >= o.twoHandHold && this._fire('scatter', now)) this.armed.two = false;
      else if (this.holds.fist2 >= o.twoHandHold && this._fire('gather', now)) this.armed.two = false;
    }

    // ---- first hand: aim, pinch, swipe, fist
    const lm = hands[0];
    const tip = lm[8], knuckle = lm[9];
    if (!tip || !knuckle || !Number.isFinite(tip.x) || !Number.isFinite(knuckle.x)) return;
    const m = this.metrics(lm);
    const g = both ? (both === 'open' ? 'OPEN' : 'FIST') : this._confirm(this.classify(m));

    const px = clamp(((1 - tip.x) * 2 - 1) * 1.22, -0.96, 0.96), py = clamp(-(tip.y * 2 - 1) * 1.15, -0.92, 0.92);
    const prePinch = m.thumbIndex < o.prePinchRatio && m.curled <= 2;
    if (!prePinch && g !== 'PINCH') {
      this.pointer.x += (px - this.pointer.x) * o.pointerSmooth;
      this.pointer.y += (py - this.pointer.y) * o.pointerSmooth;
    }
    const palmX = clamp(((1 - knuckle.x) * 2 - 1) * 1.18, -0.96, 0.96), palmY = clamp(-(knuckle.y * 2 - 1) * 1.12, -0.92, 0.92);
    const before = this.palm.x;
    this.palm.x += (palmX - this.palm.x) * o.palmSmooth;
    this.palm.y += (palmY - this.palm.y) * o.palmSmooth;
    const palmDx = this.palm.x - before;

    let status = g.toLowerCase();
    if (both) status = both === 'open' ? 'both_open' : 'both_fist';

    // aim with the index finger (not while both hands are spread or a fist is made);
    // with a letter open this is the mouse cursor, and the pinch clicks
    this.emit('aim', both || g === 'FIST' ? null : { x: this.pointer.x, y: this.pointer.y, freeze: prePinch || g === 'PINCH' });

    this.holds.pinch = g === 'PINCH' ? this.holds.pinch + dt : 0;
    if (g !== 'PINCH') this.armed.pinch = true;
    if (!warm && this.armed.pinch && this.holds.pinch >= o.pinchHold && this._fire('pinch', now)) this.armed.pinch = false;

    if (this.mode === 'browse') {
      if (!both && g === 'OPEN' && Math.abs(palmDx) > o.swipeMin) {
        this.emit('spin', { impulse: palmDx * o.swipeGain });
        status = 'swipe';
      }
    } else if (!both) {
      status = g === 'PINCH' ? 'click' : g === 'FIST' ? 'fist' : g === 'POINT' ? 'cursor' : 'paused';
    } else status = 'paused';

    // one fist: close the letter / gather the firework
    this.holds.fist = !both && g === 'FIST' ? this.holds.fist + dt : 0;
    if (g !== 'FIST') this.armed.fist = true;
    if (!warm && this.armed.fist && this.holds.fist >= o.fistHold && this._fire('fist', now)) this.armed.fist = false;

    this._status(now, hands.length, warm ? 'warmup' : status);
  }

  _status(now, hands, gesture) {
    if (now - this._lastStatusAt < 100 && gesture === this._lastGesture) return; // ~10 Hz keeps Vue cheap
    this._lastStatusAt = now;
    this._lastGesture = gesture;
    const remaining = Math.max(0, this.opts.cooldownMs - (now - this.lastDiscreteAt));
    this.emit('status', { hands, gesture, fps: this._fps.value, cooldown: remaining / this.opts.cooldownMs });
  }
}
