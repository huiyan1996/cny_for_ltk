# 🧨 3D 互动新春祝福烟花 · Interactive 3D Lunar New Year Wish Firework

Vue 3 + Vite · Three.js · MediaPipe HandLandmarker · Netlify Functions · MongoDB Atlas · 中 / EN / ไทย

- **`/`**: a Lunar New Year firework. At night a string of firecrackers burns from the bottom up; the last cracker falls down and turns into a firework tube; it goes off, the sky lights up like a New Year poster (cream → orange-red), and paper-cut icons, "贺新年" in brush strokes and all the wishes shoot out of it. Every wish is a **polaroid** in the firework. A writing brush (毛笔) follows the mouse (or your index finger) and circles the nearest polaroid in red ink; click it and it flies to the front with the letter beside it. The firework can also spread over the whole sky with the polaroids orbiting. All sound effects are synthesized (🔊 button to mute).
- **`/submit`**: a wish form. Pick one of the 18 built-in pictures, or upload your own photo. Photos are compressed in the browser and uploaded to [picui.cn](https://picui.cn/page/api-docs.html). The server translates each wish into Chinese, English and Thai automatically, then stores it in MongoDB.

---

## 1. 目录结构 / Project structure

```
cny_for_ltk/
├── netlify.toml                    # build + /api/* → functions + SPA fallback + dev server
├── package.json
├── vite.config.js
├── index.html
├── .env.example                    # MONGODB_URI etc.
├── scripts/
│   └── copy-mediapipe-wasm.mjs     # self-hosts MediaPipe WASM in public/mediapipe/wasm
├── netlify/
│   ├── functions/
│   │   ├── wishes.js               # /api/wishes  → GET / POST dispatcher
│   │   ├── get-wishes.js           # GET  list wishes
│   │   ├── create-wish.js          # POST validate → rate-limit → translate → insert
│   │   ├── upload.js               # POST /api/upload  photo → picui.cn, returns a signed URL
│   │   └── photo.js                # GET  /api/photo   same-origin proxy for polaroid pictures
│   └── lib/
│       ├── db.js                   # cached MongoClient (serverless connection reuse)
│       ├── translate.js            # Google gtx → MyMemory → original (graceful fallback)
│       ├── sanitize.js             # validation, XSS stripping, honeypot
│       ├── photo.js                # picui upload/delete, URL signing, image sniffing
│       └── http.js                 # JSON/CORS helpers, public serialiser
└── src/
    ├── main.js · App.vue · constants.js
    ├── router/index.js             # / and /submit (history mode)
    ├── i18n/                       # tiny reactive i18n + zh/en/th dictionary
    ├── api/                        # fetch client + demo-mode fallback data
    ├── gestures/
    │   └── GestureController.js    # MediaPipe (2 hands), gesture classifier, aim / pinch / swipe / fist events
    ├── festive/icons.js            # the 25 paper-cut icons (drawn on canvas) + brush font loading
    ├── three/
    │   ├── FestiveScene.js         # scene: polaroids, opening, firework ⇄ spread, brush lock, focus, camera, input
    │   ├── festiveParts.js         # sky, firecrackers, tube, icons, calligraphy, confetti, brush cursor; TIMELINE = opening timing
    │   └── focusLayout.js          # where the focused polaroid and the letter sit (shared with the UI)
    ├── sfx.js                      # synthesized sound effects (WebAudio), on/off remembered
    ├── photo/compress.js           # in-browser photo resize / re-encode before upload
    ├── components/                 # AppHeader, GesturePanel, WishModal (letter), OrnamentIcon, FestiveBackground
    └── views/                      # FireworkView.vue, SubmitView.vue
```

## 2. 交互 / Interaction

The first visit waits for a click on 点燃鞭炮 (browsers only allow sound after a click). Click or press `Space` while the firecrackers burn to skip to the launch. Coming back from another page, or opening a `/?wish=<id>` link, goes straight to the launch.

| Input | Browsing the firework | Letter open |
|---|---|---|
| Mouse move | The brush follows and locks onto the polaroid under / near the cursor | – |
| Click a polaroid / tap a polaroid | It flies to the front and the letter opens beside it | – |
| Left-drag / one-finger swipe | Spin the firework (with inertia) | – |
| Wheel / two-finger pinch | Zoom | – |
| Click / tap empty space, `Space`, or the 展开 / 合拢 button | Spread the firework over the sky / gather it back | Close the letter |
| `←` `→` `Esc` | – | Previous / next / close |
| ☝️ Point your index finger | The brush follows your fingertip and snaps to the nearest polaroid | – |
| 👌 Pinch thumb + index | Open the locked polaroid | – |
| 🖐️ Open palm, push sideways | Spin the firework | – |
| 👐 Both hands open | Spread over the sky | – |
| ✊✊ Both fists | Gather back | – |
| ✊ One fist (~0.35 s) | Gather (when scattered) | Close the letter |

Safeguards against false triggers:
- A gesture counts only when it wins 60 % of the last 6 frames.
- Nothing fires during the first 1.5 s after the camera starts.
- A pinch / fist fires once; the hand must change shape before it fires again, plus a 0.7 s cooldown.
- While the fingers close for a pinch the lock is frozen, so the target does not jump.
- With a letter open only the fist works.

Camera frames are processed locally in the browser and never uploaded.

## 3. 本地运行 / Run locally

Requirements: **Node ≥ 20.19** (the MongoDB 7 driver requires it).

```bash
npm install                 # also copies MediaPipe WASM into public/mediapipe/wasm
cp .env.example .env        # fill in MONGODB_URI (see §4)
npm i -g netlify-cli        # once
npm run dev                 # netlify dev → http://localhost:8888 (Vite + Functions together)
```

To work on the frontend only, run `npm run dev:vite` (http://localhost:5173). Without the API, the app switches to **demo mode**: it shows 18 sample polaroid wishes, and new wishes are saved only in that browser's localStorage, untranslated; photos are kept there as small data URLs instead of being uploaded.

> The camera needs a **secure context**: `localhost` or HTTPS. To test gestures on a phone, use the deployed HTTPS site.

## 4. MongoDB Atlas

1. Create a free **M0** cluster at <https://cloud.mongodb.com>.
2. Under **Database Access**, add a user with *Read and write to any database*. You can restrict it to the `cny2027` DB instead.
3. Under **Network Access**, add `0.0.0.0/0`. Netlify Functions have no fixed egress IPs.
4. Go to **Connect → Drivers** and copy the connection string:
   `mongodb+srv://USER:PASS@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`
5. Nothing else to set up. The `cny2027` database, the `wishes` collection and its indexes are created on the first request.

## 5. 部署到 Netlify / Deploy

**Git-based (recommended)**
1. Push this folder to GitHub or GitLab.
2. In Netlify, choose **Add new site → Import an existing project** and pick the repo. `netlify.toml` already sets the build command (`npm run build`), the publish dir (`dist`), the functions dir and Node 22.
3. Under **Site configuration → Environment variables**, add:

| Key | Value | Required |
|---|---|---|
| `MONGODB_URI` | your Atlas connection string | ✅ |
| `MONGODB_DB` | `cny2027` (keeps these letters apart from the Christmas ones) | optional |
| `MONGODB_COLLECTION` | `wishes` | optional |
| `IP_HASH_SALT` | any random string (used by the rate limiter) | recommended |
| `PICUI_TOKEN` | picui.cn API token (user centre). Without it, photos are guest uploads | recommended |
| `PICUI_STRATEGY_ID` / `PICUI_ALBUM_ID` | picui storage strategy / album | optional |
| `PHOTO_SIGNING_SECRET` | key that signs photo URLs (default: derived from `IP_HASH_SALT` + `MONGODB_URI`; changing it breaks existing photos) | optional |

4. Deploy. Then check `https://<site>.netlify.app/api/wishes`; it should return `{"wishes":[],"count":0}`.

**CLI**
```bash
netlify login
netlify init                      # link / create the site
netlify env:set MONGODB_URI "mongodb+srv://..."
netlify deploy --build --prod
```

## 6. API

| Method | Path | Body / Query | Response |
|---|---|---|---|
| `GET` | `/api/wishes` | `?limit=300` (max 500) | `200 { wishes: Wish[], count }`: approved wishes only |
| `POST` | `/api/wishes` | `{ nickname ≤24, message, photo, frame? }` | `201 { wish, pending: true }` · `400 { fields }` · `429` |
| `POST` | `/api/upload` | raw image bytes (JPEG / PNG / WebP / GIF, ≤ 4 MB) | `201 { url, key, sig, src }` · `413` · `415` · `429` |
| `GET` | `/api/photo` | `?u=<picui url>&s=<signature>` | the image (immutable, CDN-cached) · `403` |

Every wish is a polaroid (`ornamentType: "polaroid"`). `photo` is required and is either a built-in picture, `{ preset: "preset-01" … "preset-18" }` (files in `public/presets/`), or an uploaded photo, `{ url, sig, key }` exactly as `/api/upload` returned it. `frame` is the polaroid frame colour: `gold` (default), `red` or `black`; anything else becomes `gold`. Wishes saved before frame colours existed are returned as `gold`. Admins can change it in the edit dialog.

**How photos work**
1. The browser shrinks the photo (long edge ≤ 1280 px, JPEG, usually 150–400 KB) and posts it to `/api/upload`.
2. The function checks the bytes really are an image, rate-limits (10 uploads per IP per 10 minutes), forwards it to `https://picui.cn/api/v1/upload` with `PICUI_TOKEN`, and signs the returned URL with an HMAC.
3. `create-wish` only accepts a photo whose signature checks out, so nobody can put an arbitrary URL in the firework.
4. picui sends no CORS headers, and WebGL cannot draw cross-origin pictures without them, so the scene loads every photo through `/api/photo` (same origin). That proxy only fetches signed URLs and is cached by the browser and Netlify's CDN.
5. Deleting a polaroid wish in `/admin` also deletes its picui image (only when `PICUI_TOKEN` is set and owns that image).

Photos on picui are public: anyone with the link can see them.

Stored document:
```json
{
  "_id": "…", "nickname": "Ming", "originalLang": "zh",
  "content": { "original": "祝 LatteKim 新年快乐，万事胜意！", "zh": "…", "en": "…", "th": "…" },
  "ornamentType": "polaroid", "photo": { "url": "https://…", "key": "…" }, "status": "approved", "createdAt": "2027-01-14T15:00:00Z",
  "translationStatus": { "en": "google", "zh": "original", "th": "google" },
  "ipHash": "…"
}
```
A preset is stored as `"photo": { "preset": "preset-07" }`, the frame as `"frame": "red"`. The API never returns `translationStatus` or `ipHash`, and returns photos only as `photo.src`: `/presets/preset-07.webp` for a preset, the `/api/photo` proxy path for an upload.

Security:
- Input is cleaned on the server: tags, `<>` and backticks, `javascript:`, control and bidi characters are stripped, lengths are enforced, and a photo must be a known preset or a signed upload.
- A honeypot field catches bots.
- Each IP may post 5 wishes per 10 minutes (the IP is stored only as a salted hash).
- Request bodies are capped at 4 KB.
- The frontend renders wish text only through Vue interpolation, never `v-html`.

## 7. 翻译降级 / Translation fallback

Each target language is tried in this order:
1. Google `translate_a/single?client=gtx`. This call also detects the source language.
2. MyMemory, if Google fails.
3. The original text, if both fail.

A failed translation never blocks saving the wish. Both services are free, unofficial endpoints with rate limits. For heavy traffic, swap `netlify/lib/translate.js` for a paid API.

## 8. 管理页面 / Admin page

A wish manager lives at **`/admin`**. It is not linked from the menu, so open it by typing the URL.

- **Sign in:** use the password in the `ADMIN_PASSWORD` environment variable (at least 8 characters). Without it, the admin page stays disabled. Locally the password is in `.env`. On Netlify, add it under Site configuration → Environment variables, then redeploy.
- **Features:**
  - List wishes, newest first, 50 per page.
  - Search by nickname or wish text.
  - Multi-select and bulk delete.
  - Edit every field except the submit date: nickname, original language, and the original, 中文, English and ไทย text.
  - "Re-translate from original" refills the three translations automatically.
- **Security:**
  - Signing in issues a signed token valid for 12 hours, kept in `sessionStorage`, so it is cleared when the tab closes.
  - 10 wrong passwords from one IP lock that IP out for 15 minutes.
  - Changing `ADMIN_PASSWORD` signs out every session.
  - Admin responses are never cached or indexed.
- **Deadline:** letters close at 2027-02-05 12:00 (GMT+8), New Year's Eve. To change it, edit both `src/deadline.js` and `netlify/lib/deadline.js` (and the texts in `src/i18n/messages.js`).
- **Review:** new wishes are saved with `status: 'pending'` and stay out of the firework until an admin approves them on `/admin` (the 待审核 tab). Approved wishes can be taken down again. Older wishes without a `status` count as approved.
- **API:** `/api/admin`, handled by `netlify/functions/admin.js`. Review: `GET ?status=pending|approved`, `POST ?action=moderate { ids, status: 'approved'|'pending' }`. Every call except `?action=login` needs `Authorization: Bearer <token>`.

## 9. 背景音乐 / Background music

One song on a loop, in two files: `public/audio/bgm-lite.mp3` (96 kbps, ~4 MB) and the original `public/audio/bgm.mp3` (320 kbps, ~13 MB).

- **Playback:**
  - Music is on by default. Browsers only allow sound after a user action, so it starts on the visitor's first click, tap or key press.
  - The header button turns it on or off, and the choice is remembered.
  - It fades in and out, and pauses while the tab is in the background.
  - The lite file plays first so music starts quickly. The original downloads in the background a few seconds later, and from the second time round the loop plays the original. If it is not ready yet, the lite file loops again.
  - Nothing is downloaded until music starts.
- **Changing it:** replace `public/audio/bgm.mp3`, then make a new lite copy, e.g. `ffmpeg -i bgm.mp3 -map 0:a -map_metadata -1 -b:a 96k bgm-lite.mp3`. Only use music you have the rights to.
