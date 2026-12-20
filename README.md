# SignBridge Desk

**Accessible Two-Way ASL Front-Desk Kiosk & Clinic Reception Desk — Powered by Sign-Speak IRIS 5**

- **Live Prototype (Free, HTTPS):** https://signbridge-desk.tungbengpx1.workers.dev
- **Custom domain (same deployment):** https://signbridge.tunglabs.dev
- **Demo Video (2m 26s, Voiced + Captions):** https://youtu.be/8njJ6bq8Dqg
- **Health Check:** https://signbridge-desk.tungbengpx1.workers.dev/api/health

Built for **The IRIS 5 Hackathon (Sign-Speak)**. SignBridge Desk bridges real-time communication between Deaf/Hard-of-Hearing visitors who use American Sign Language (ASL) and hearing front-desk staff at clinics, pharmacies, municipal offices, and hospitality counters — with **zero ASL knowledge required** for staff or judges to test.

---

## Why SignBridge Desk?

Front-desk check-in is one of the highest-friction moments for Deaf visitors: human interpreters are rarely available on-demand for a 3-minute reception exchange, and passing clipboards back and forth breaks dignity and speed. SignBridge Desk provides a **Deaf-first, WCAG-AAA high-contrast, two-way ASL workspace** where:

1. **Deaf Visitor signs via webcam** -> Sign-Speak **IRIS 5** streams real-time captions (`slr.transcript.delta` / `slr.transcript.done`, with continuous phrase locking) + optional spoken English audio (`POST /audio/speech`) for staff.
2. **Front-Desk Staff types, clicks a Quick Phrase, or speaks** -> Sign-Speak **SLG** renders a clear 720p signing avatar back to the visitor (live WebRTC `slg.render` or cached `POST /sign/generations`).
3. **Judges with zero ASL knowledge** can verify the live IRIS 5 integration in one click via **Judge Instant-Try Mode** using Sign-Speak's official public ASL explainer video or any uploaded `.mp4`/`.webm`/`.mov` clip.

---

## Try it (for judges) — 3 steps, about 2 minutes

1. **ASL → English, one click, no camera:** open [Judge Instant-Try](https://signbridge-desk.tungbengpx1.workers.dev/?mode=judge) and press **Run Official Sign-Speak ASL Sample**. Sign-Speak's own public ASL explainer video is sent to **IRIS 5**; timed English caption segments come back and can be exported as SRT/VTT or rated via `POST /feedback`.
2. **English → ASL avatar reply:** open the [Quick-Phrase Avatar Board](https://signbridge-desk.tungbengpx1.workers.dev/?mode=phrases) and click a front-desk phrase to render a real 720p Sign-Speak signing avatar (cached after first render).
3. **Live two-way desk:** on the [Live Front Desk](https://signbridge-desk.tungbengpx1.workers.dev/) press **Start Live Two-Way WebRTC Desk** and allow the camera. A Deaf visitor signs → IRIS 5 live captions + optional spoken English (TTS) for staff; staff type/click/speak → signing avatar for the visitor.

The in-app **3-step guide** at the top of the page walks through the same flow and can be hidden.

## Mapping to the IRIS 5 judging criteria

| Criterion (weight) | How SignBridge Desk addresses it |
|---|---|
| Meaningful impact on the Deaf community (30%) | Targets front-desk check-in — a short, high-friction exchange where on-demand interpreters are rarely available — so Deaf ASL users can check in directly instead of passing notes. Two-way: visitor signs, staff reply in ASL via avatar. |
| Technical implementation (25%) | Real IRIS 5 realtime WebRTC (iris.5.glance + continuous beta), batch `/sign/translations`, `/sign/generations` (720p SLG), `/audio/speech`, `/feedback`, `/usage`. Secret key stays server-side in the Cloudflare Worker; browser gets short-lived client secrets. Upload validation, polling timeouts, error states. 23 automated tests. |
| Innovation and creativity (20%) | Closed two-way loop in one kiosk: SLR captions → TTS for staff, staff text/phrase → SLG avatar, plus conversation timeline export (SRT/VTT/TXT) and caption correction feedback back to Sign-Speak. |
| Accessibility and user experience (15%) | High-contrast light and dark themes, caption size S–XL, keyboard shortcuts, skip link, visible focus, `aria-live` captions and status, `role="alert"` errors, `prefers-reduced-motion` support, preferences remembered, mobile/tablet layout, typed/quick-phrase alternatives when no camera is available. |
| Demonstration and presentation (10%) | [Demo video](https://youtu.be/8njJ6bq8Dqg) (2m 26s, voiced + captions), in-app judge guide, deep links for each mode, API telemetry drawer showing live latency and real job IDs. |

## Architecture

```
Browser SPA (React 19 + Vite + Tailwind CSS v4 · WCAG-AAA High Contrast)
  |-- Live Front Desk (Dual-View WebRTC: Webcam SLR + Live Avatar SLG)
  |-- Judge Instant-Try (Official ASL Sample / Upload + Synced Segments)
  |-- Front-Desk Quick-Phrase Avatar Board (720p SLG + In-Memory Cache)
  |-- Two-Way Conversation Timeline (SRT / VTT / TXT + Caption Feedback)
  +-- IRIS 5 API Telemetry Drawer (Live Status, Latency, Real Job IDs)
        |                                          |
        | /api/* (no secrets in browser)           | WebRTC (s8k_cs_*)
        v                                          v
Cloudflare Worker (worker/index.ts)        Sign-Speak Realtime WebRTC
  • Holds SIGN_SPEAK_API_KEY in env          POST /v1/realtime/calls
  • Validates & proxies all REST calls       PATCH trickle-ICE (RFC 8840)
  • Serves Static Assets (SPA)               DataChannel sign-speak-events
        |
        v
Sign-Speak API v1 (https://api.sign-speak.com/v1)
  /realtime/client_secrets · /files · /sign/translations (IRIS 5)
  /sign/generations (slg.3.md 720p) · /audio/speech · /feedback · /usage
```

---

## Sign-Speak API Integration Table

| Feature | Worker Route | Sign-Speak Endpoint | Model / Config |
|---|---|---|---|
| Live Two-Way WebRTC | `POST /api/realtime/secret` | `POST /v1/realtime/client_secrets` + Browser `POST /v1/realtime/calls` | `iris.5.glance` (+ `Sign-Speak-Beta: slr-continuous`), `asr.1`, `slg.3.md` |
| ASL Video Upload | `POST /api/files`, `GET /api/files/:id` | `POST /v1/files` (`purpose` before `file`), `GET /v1/files/{id}` | Multipart media upload |
| ASL Video -> English | `POST /api/translations`, `GET /api/translations/:id` | `POST /v1/sign/translations`, `GET /v1/sign/translations/{id}` | `iris.5.glimpse` / `glance` / `view` / `gaze` |
| English -> ASL Avatar | `POST /api/generations`, `GET /api/generations/:id` | `POST /v1/sign/generations`, `GET /v1/sign/generations/{id}` | `slg.3.md`, `720p`, `default-female` / `default-male` / `v2-subject-3` |
| Spoken English TTS | `POST /api/speech` | `POST /v1/audio/speech` | Synchronous `audio/mpeg` (`en`) |
| Caption Feedback | `POST /api/feedback` | `POST /v1/feedback` | Real `segment_id` rating & correction |
| Live Quota Telemetry | `GET /api/usage` | `GET /v1/usage` | Rolling 30-day usage & quota |

---

## Live API Smoke-Test Verification

All core endpoints were verified against `https://api.sign-speak.com/v1` on 2026-12-20:

- `POST /v1/sign/translations` (`iris.5.glance` on official `hackathon-asl-explainer.mp4`): `202` -> `completed` (`slrtx_bb203de27bc84b77ae5855606ef4d38f`, 15 timed segments)
- `POST /v1/sign/generations` (`slg.3.md`, `720p`): `202` -> `completed` (`slggen_7f260088bc304adf80c8896680a078eb`, 3.25s MP4 signing avatar)
- `POST /v1/audio/speech` (`default-female`, `en`): `200` (`audio/mpeg`, 15,408 bytes)
- `POST /v1/realtime/client_secrets` (`slr` + `asr` + `slg`, `continuous: true`): `201` (`cs_0b5fee7369fa4fd59f38e209c110106c`, 2 ICE servers)
- `POST /v1/feedback` (real segment `seg_8b3e6826b4c54fc38fa5b3e3bcefaa54`): `201` (`fb_3ec5f3b1e3d1410f8a2aafb96a153ba4`)
- `GET /v1/usage`: `200` (verified live credit accounting)

---

## Local Development

```bash
npm install
cp .env.example .dev.vars
# Add your Sign-Speak secret key (s8k_sk_...) to .dev.vars

# Run unit & API route tests
npm test   # 23 tests: worker routes, upload validation, formatters, prefs/deep links

# Typecheck & production build
npm run typecheck
npm run build

# Run local Cloudflare Worker + static assets
npm run dev:worker
```

## Security & Privacy

- `SIGN_SPEAK_API_KEY` is kept strictly server-side (Cloudflare Worker secret) and is never sent to or stored in the browser.
- Real-time WebRTC uses short-lived single-session client secrets (`s8k_cs_...`) minted server-side.
- `.env*` and `.dev.vars` are gitignored.

## License

MIT — see [LICENSE](./LICENSE).
