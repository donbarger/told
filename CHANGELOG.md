# Changelog

All notable changes to **Told** are documented here.
The format is loosely based on [Keep a Changelog](https://keepachangelog.com/).

## Unreleased: security dependency updates (2026-12-24)

- Security lockfile refresh: `vite` 6.4.5 → 6.4.6 (GHSA-p4f5-76q4-ffq7, critical, dev server only), `semver` 6.3.1 → 6.3.2. Dev dependencies, so not listed in `sbom.cdx.json`.

## Unreleased — unknown /api paths answer JSON (2026-12-13)

- **`/api/<anything unmatched>` now returns `404 {"error":"Not found"}`** instead of Express's HTML
  error page, which the frontend reported as `Unexpected token '<'` (#2). Guarded routers still answer
  401 first. New routes test covers GET and POST.

## Unreleased — better-sqlite3 12.11.1, ready for Node 26 (2026-12-12)

- **better-sqlite3 12.9.0 → 12.11.1.** 12.9.0 has no prebuilt binary for Node 26, so after the droplet
  moves off Node 22 (end of life 2027-04-30, donbarger/claude-config#40) `npm ci` would fall back to
  compiling, and the droplet has no `make`. 12.11.1 ships prebuilds for Node 22 and 26. No code change;
  the 28 backend tests pass on both.

## Unreleased — narration on Gemini TTS, with a mood per story (2026-11-29)

- **Narration now comes from Gemini 3.8 Flash-Lite TTS through OpenRouter**, voice Kore. The
  self-hosted Kokoro server stays as the fallback when OpenRouter is unset or fails.
- **Each story has a delivery mood** (`NARRATION_MOOD` in `backend/lib/prompts/<story>.js`), sent in
  Gemini's separate `instructions` field (in `input` the model reads it aloud). The server picks it
  from the story id; the client sends `storyId` to `/api/tts/sign` and can never send a voice or
  instruction text. The signature now covers the story too.
- **Cache:** Gemini files are keyed by provider + model + voice + mood + text, so changing any of them
  never serves stale audio. Kokoro keeps its original key, so the existing cache still serves as the
  fallback. Fallback audio is never written under the Gemini key, and it is sent `no-store` so the
  browser doesn't pin the Kokoro voice to a line either; the next request tries Gemini again.
- **OpSec:** OpenRouter ignores `provider.only` on `/audio/speech`, so `lib/tts.js` hard-codes the one
  model it may send there (`SPEECH_MODELS_ALLOWED`) and refuses anything else before any network call.
- `/api/tts/health` is ok when either provider works, and reports both.
- The game route's pre-render passes the story id, so it warms the same file the player will ask for.
- New `tests/tts.test.mjs` (provider chain, cache keys, fallback caching, allow-list, request shape,
  browser cache headers); the routes test covers mood injection and story-swapped signatures.
- Needs `OPENROUTER_API_KEY` in `backend/.env` on the droplet (a deploy does not write `.env`).

## Unreleased — summary for the unified FaithBot admin (2026-11-22)

- **New `GET /api/internal/summary`**, a server-to-server endpoint the FaithBot admin calls on
  the same droplet (`127.0.0.1:3002`) to show Told in its Product switch. Aggregates only:
  user and game counts, completion rate, average ending stats, plays per parable, plays per day
  (`last7`). `since`/`until` (ISO) narrow the dated counts. No emails, names or ids.
- **Off by default.** It is a bare 404 unless `TOLD_INTERNAL_TOKEN` is set in `backend/.env`, and
  even then it answers only when `X-Internal-Token` matches (constant-time), the request carries
  no `X-Forwarded-For`/`Forwarded` (so nothing through Caddy), and the TCP peer is loopback.
- Mounted ahead of CORS, `optionalAuth` and the `/api` rate limiter, so it needs no sign-in and the
  admin's polling never uses a player's rate-limit budget.
- `npm test` now runs every `tests/*.test.mjs`; new `tests/internal.test.mjs`, and the routes
  smoke test calls the endpoint through the real `server.js`.

## Unreleased — narration needs a signed-in player (2026-11-17, #3)

- **`/api/tts` is no longer open to anyone.** Before, any caller could have the narration server
  synthesize arbitrary text, and every miss wrote a new WAV into a cache nothing evicts.
- `GET /api/tts` now plays only a URL signed for that exact text and voice (HMAC, keyed from
  `JWT_SECRET`), minted by the new `POST /api/tts/sign`, which needs a session. `POST /api/tts`
  needs a session too. `/api/tts/health` stays public so the page can decide whether to show the button.
- Why not plain `requireAuth`: narration plays through an `<audio>` element, which cannot send the
  Bearer header told authenticates with, so it would have silenced narration for everyone.
- `NarrationButton` signs as soon as a scene's text arrives, so a tap still calls `play()` inside the
  gesture (Safari requires it). Signatures are deterministic, so the year-long browser cache still applies.
- The route-guard test no longer exempts `/api/tts`; four narration tests cover the gate.
- **Ship backend and frontend together** (`./deploy.sh` does): an old page against the new backend gets 401 on narration.

## Unreleased — security advisories (2026-11-08)

- **`npm audit` is clean in both workspaces again.** Dependency-only change; no app code moved.
- Backend: the `overrides` pins were what held the tree on vulnerable versions, so they moved:
  `qs` 6.15.2 → 6.16.2 and `body-parser` 1.20.6 → 1.20.9. That lets `express` take its patch
  release, 4.22.1 → 4.22.3 (still `^4.19.2` in `package.json`). Clears the high `body-parser`
  and `express` advisories and the moderate `qs` ones.
- Frontend: `vite` 6.4.3 → 6.4.5 and `source-map-js` 1.2.1 → 1.2.2 (high), lockfile only.
  Both are build-time; nothing in them ships to the browser.
- `sbom.cdx.json` regenerated with syft; `SBOM.md` history updated.

## Unreleased — Claude via the Anthropic API directly (#30)

- **Scenes now come straight from Anthropic**, through the official SDK
  (`@anthropic-ai/sdk` 1.3.0, pinned), instead of through OpenRouter. Same model family,
  now addressed by Anthropic's ID: `claude-haiku-5-5` (was `anthropic/claude-haiku-5.5`).
  Told called no other model, so OpenRouter is gone from the app entirely.
- **New env var `ANTHROPIC_API_KEY`** replaces `OPENROUTER_API_KEY`. Told gets its own key
  (Keychain `TOLD_ANTHROPIC_API_KEY`), written into the droplet's `backend/.env`. Without it,
  `/api/game/next` answers 503 "Scene generation not configured" instead of failing upstream.
- **Thinking stays on**, because on Anthropic's API Haiku 5.5 has no way to turn it off.
  The request sets `output_config.effort: "low"` (the default is medium, and a player is
  waiting on each card) and raises `max_tokens` from 750 to 16,000 so the thinking cannot
  eat the card's budget. Only `text` blocks become the card; thinking blocks are dropped.
- **Refusals and truncation are errors, never cards.** `stop_reason: "refusal"` or
  `"max_tokens"` returns a 500 that the game shows like any other server error. Haiku 5.5
  has no server-side refusal fallback, so none is requested. No `temperature`, `top_p` or
  `top_k` is sent: API version 2026-10-21 rejects them.
- **The routes suite now exercises scene generation** against a fake Anthropic server it
  starts itself: it checks the exact request (model, effort, max_tokens, no sampling
  parameters, no fallback, no prefill), that thinking never leaks into the card, and that
  a refusal and a `max_tokens` cut-off are both refused. Still no network, no real key.
- `sbom.cdx.json` regenerated with syft; `SBOM.md`, `README.md` and `DEPLOY.md` updated.

## 2026-10-15 — deployed (b41ce33)

- **Scenes now come from Claude Haiku 5.5** (was Haiku 4.5, which is still active but
  reached its earliest possible retirement date that day). Tested side by side on four stories with the real
  prompts: 5.5 keeps to the 3-5 sentence rule that 4.5 routinely overran, drops the em
  dashes the style rules forbid, and answers in about 3.5s against 5.5s.
- **Thinking is turned off** (`reasoning: { enabled: false }`). Haiku 5.5 reasons by
  default and that reasoning counts against `max_tokens`, so with the old request every
  call spent its 750 tokens thinking and returned no card at all.
- **Dropped `temperature: 0.85`.** Claude 4.7 and later reject a non-default temperature
  on Anthropic's API; OpenRouter tolerating it is not something to rely on.
- **Verified live after the deploy:** an authenticated `/api/game/next` call on production
  returned a complete Prodigal card from Haiku 5.5 in 3.2s.

## 2026-09-01

- **Added `deploy.sh`.** Told had a documented procedure in `DEPLOY.md` and no script, so
  every deploy was hand-typed and Compass's agent could not run one at all. The script
  does what the runbook said, plus the two checks the runbook was missing: it refuses to
  pull when the droplet holds unpushed commits (a pull would discard them), and it backs up
  `frontend/dist` first because `vite build` empties its output directory — a build that
  fails partway otherwise leaves no site rather than the previous one.
- It **pulls on the droplet** rather than shipping a local build, because `/opt/told` is a
  real git checkout that can reach GitHub. That keeps one source of truth for what
  production runs: `git log` there answers it.
- No `git push` at the end, unlike the house pattern. It runs unattended from a shallow
  clone, and whatever is being deployed is already on main — that is what made it
  deployable.
- The smoke test is the gate, not a courtesy: a non-zero exit is how Compass learns a
  release failed, so `/` and `/health` must both answer or the deploy reports as broken.

- **Deployed to production**: vite `^5.3.4` → `^6.4.3` and postcss to 8.5.18, clearing
  three high-severity advisories. Both bumps were made by **Blaze**, the Compass agent —
  `#12` was reviewed and merged by hand, `#13` was opened, checked and merged with no
  human in the loop. Rebuilt on vite 6 with no errors; the landing page and bundle were
  verified in a real browser rather than by a status code.
- **`DEPLOY.md` pointed at `/var/www/told`; the app actually runs from `/opt/told`.**
  Seven occurrences corrected. The documented procedure now also fetches and checks
  `origin/main..HEAD` is empty before pulling — a droplet holding unpushed commits would
  otherwise be rolled backwards — and backs up `frontend/dist` first, because `vite build`
  empties its output directory and a build that fails partway leaves no site at all.
- **Noted for cleanup:** `frontend/src/analytics.js` exists on the droplet and is not in
  git. Nothing imports it, so it is harmless today, but production carries a source file
  no checkout has.

## [Unreleased] — 2026-08-04

- Added `SBOM.md` — Software Bill of Materials (dependencies, external services, AI models and provider routing, infrastructure, licenses). Required in every repo; update it whenever the dependency surface changes.

## [0.5.0] — 2026-04-21

### Added
- **5 new seeker-focused stories** — catalog grows from 19 to 24 stories, all chosen for people who are exploring faith rather than deepening it:
  - *I Was Blind* (Man Born Blind / John 9:1–41) — stats: Belonging, Testimony, Sight. Five phases: mud, neighbors, pharisees, exile, worship.
  - *On the Ground* (Woman Caught in Adultery / John 8:1–11) — stats: Shame, Voice, Seen. Four phases: dragged, ground, cleared, freed.
  - *The Find* (Hidden Treasure and Pearl / Matthew 13:44–46) — stats: Certainty, Cost, Joy. Four phases: searching, counting, sold, joy.
  - *The Last Hour* (Laborers in the Vineyard / Matthew 20:1–16) — stats: Resentment, Worth, Grace. Four phases: waiting, field, wage, reckoning.
  - *Among the Tombs* (Gerasene Demoniac / Mark 5:1–20) — stats: Chaos, Isolation, Name. Four phases: tombs, shore, legion, sent.
- **Backend system prompts** for all 5 new stories with phase maps, stat axes, and scene-type guidance calibrated for the seeker perspective.
- **SVG story art** for all 5 new stories in `StoryArt.jsx`:
  - *I Was Blind* — figure kneeling at pool edge, both hands raised to eyes, first light on the water
  - *On the Ground* — woman crouching in an emptied courtyard, stones scattered on the ground untouched, writing marks in the dirt
  - *The Find* — merchant at a lamp-lit table, pearl raised into the light, the rest of the inventory around him
  - *The Last Hour* — lone figure standing in the hiring square in late-afternoon light, others long gone to the vineyard
  - *Among the Tombs* — dark hillside with carved tomb openings, broken chain, boat light on the water below

---

## [0.4.0] — 2026-04-21

### Added
- **8 new stories** — catalog grows from 11 to 19 complete parables and encounters:
  - *The Years I Stayed* (Elder Brother / Luke 15:25–32)
  - *The Better Prayer* (Pharisee and Tax Collector / Luke 18:9–14)
  - *The Other Room* (Mary and Martha / Luke 10:38–42)
  - *What I Couldn't Say* (Nicodemus / John 3:1–21)
  - *The Bigger Barn* (Rich Fool / Luke 12:13–21)
  - *Not Ready* (Ten Virgins / Matthew 25:1–13)
  - *The Step* (Peter Walking on Water / Matthew 14:22–33)
  - *Do You Want to Get Well?* (Pool of Bethesda / John 5:1–15)
- **Backend system prompts** for all 8 new stories — each follows the shared scaffold with 4 story phases, three stat axes, 10 core rules, and scene-type guidance.

### Changed
- **Complete StoryArt redesign** — all 19 stories now have bespoke SVG illustrations. The prior release had 5 custom pieces and a generic fallback for the rest; now every card on the Story Select screen gets a unique scene:
  - *The Portfolio* (Talents) — figure slumped at dark desk, sealed envelope untouched, city in window
  - *The Debt* — fluorescent office hallway, suited figure grabbing a smaller person, torn "FORGIVEN" document on the floor
  - *The Gate* / Lazarus — iron estate gate at night, warm amber glow inside, Lazarus lying outside
  - *The Better Prayer* — morning community room split between a presenter and a lone hunched figure at the back
  - *The Fight* — institutional corridor, woman with fist raised to knock again, rejection notices on the floor
  - *The Step* — Peter sinking from the waist, arm thrust upward, luminous divine hand reaching down through the storm
  - *Not Ready* — midnight corridor split in two: five figures with lit candles walking through an open door into warmth; five with dead candles at a closed door
  - *The Bigger Barn* — glass executive office at night, laptop glowing green with financial charts, single fading star overhead
  - *What I Couldn't Say* — suited professional alone at a small table with a single lamp, briefcase on the floor, private question in a public man
- **Contrast and readability pass** on all night/interior scenes — background gradients lifted from near-black to visible dark, glow radii and opacities boosted, figure colors given warm skin tones so characters read clearly against their settings.
- **Serif font: EB Garamond → Lora** — Lora's larger x-height and stronger stroke contrast hold up better at the small sizes used for journal entries, phase labels, and choice callouts.
- **Minimum label size bumped** — all UI labels previously below `0.65rem` raised to that floor; journal prose and featured-text sizes also bumped to improve legibility at small viewport sizes.

### Fixed
- **Production TTS narration** — `TTS_SERVER_URL` was missing from the Digital Ocean production environment, causing the health check to return `ok: false` and the narration button to never render. Added `TTS_SERVER_URL` and `HF_TTS_VOICE` to the droplet `.env` and restarted PM2. Narration now works at `told.thegreatpursuit.faith`.
- **Dev server CORS drift** — accumulated stale Vite dev servers on ports 5175–5177 caused active sessions on 5177 to be rejected by the backend CORS allow-list (which only trusts 5175). Fixed by killing stale processes.

---

## [0.3.0] — 2026-04-21

### Deployed
- **Live at `https://told.thegreatpursuit.faith`** on the IMB Innovation Digital Ocean droplet.
  - Caddy reverse proxy handles TLS (Let's Encrypt) and security headers.
  - Told backend runs under PM2 as service `told`.
  - Installed at `/opt/told`; PM2 process list saved so it survives reboot.
  - DNS A record `told.thegreatpursuit.faith` → droplet IP.
  - Google OAuth client authorized for `https://told.thegreatpursuit.faith`.

### Added
- **`DEPLOY.md`** — full runbook for first-time deploy and subsequent updates.
- **Three UI templates** for storytelling — declared per story via `template`:
  - `journey` — original card-swipe deck with phase-timeline journal sidebar.
  - `encounter` — full-bleed reader, tap buttons, no stats during play.
  - `witness` *(current default)* — contemplative reader, reflection prompts, no stats, paper-warm background.
- **StoryArt** — inline SVG illustrations per story (Prodigal road, Samaritan lamplit street, Widow temple with coins, Sower field, Zacchaeus in a sycamore, plus a thematic fallback).
- **Story Select hero** — context-aware recommendation at the top of the grid:
  - New user → "Start here: The Prodigal Son"
  - In-progress game → "Pick up where you left off"
  - Some stories played → "Just added" surfaces an unplayed one
  followed by the full grid with **"Played" badges** and an "N of 11 played" counter.
- `/api/auth/me` now returns `history: { completed: string[], inProgress: {storyId,startedAt} | null }` so the frontend can choose the hero.

### Security
- **Backend now binds `127.0.0.1` only.** Previously it bound `0.0.0.0:3002`, which would let clients bypass Caddy's CSP/HSTS/security headers by hitting the port directly. Caddy remains the only public entry point.
- **`users.db` permissions tightened to `600`** in production (previously world-readable `644`).
- Verified no secrets have ever been committed to git history. `.env` stays out of VCS; `600 root:root` on the droplet.
- Confirmed CORS origin allow-list rejects foreign origins. Rate limit (60 req/min/IP) active on all `/api/*`.
- `npm audit --omit=dev` → 0 known vulnerabilities on production dependencies.

### Changed
- Default story template switched from `journey` (card-swipe) to `witness` — all eleven stories now use the contemplative reader by default. Individual stories can opt into other templates by setting `template: 'journey'` or `template: 'encounter'`.

---

## [0.2.0] — 2026-04-21 (IMB brand overhaul)

### Changed — IMB brand system
- **Visual system now follows IMB's canonical brand** (aligned with Harvest Fields / imb.org).
  - Palette: IMB navy `#1B365D`, teal `#009681`, orange `#E87722`, red `#B83A4B`, gold `#B8893F`, light `#F7F8FA` surface — replacing the prior near-black + desaturated gold palette.
  - Type: **Nunito Sans** (display/UI), **Source Sans 3** (body), **Lora** / **EB Garamond** (narrative + verses) — replacing Playfair Display + Inter.
  - Default surface is light; dark navy gradient reserved for hero moments (Landing hero, Title screen, EndScreen hero, "Get involved" CTA block).
- **IMB Innovation logo** added to Landing hero (white on navy) and Story Select header (navy on light).
- All component styling rebuilt under new tokens: StorySelect cards, TitleScreen, GameScreen (mobile + desktop), DesktopScene, journal timeline, narration button, stat bars, SettingsModal, AdminScreen, EndScreen (pull-quote + "Get involved" block with teal IMB CTA + ghost Share button), choice buttons (IMB red-left / teal-right).
- Favicon regenerated: IMB navy with white serif "T" and teal accent.
- Swipe overlays use IMB red/teal instead of generic red/green.
- WCAG contrast raised: narrative body at full ink; muted text meets AA on light.

### Added
- `ADMIN_EMAILS` default now includes `dbarger@imb.org,donbarger@gmail.com`.
- Privacy/Terms pages with IMB brand treatment — rewritten for Told (interactive parables language, Google-OAuth-only auth language, no references to AI provider specifics).
- Scripture pull-quote and "Get involved with IMB" CTA block with share button on EndScreen.

### Removed
- Landing sign-in privacy disclaimer line (kept only the footer Privacy Policy link).

---

## [0.1.1] — earlier 2026-04-21 (first multi-story release)

### Added
- **Told** brand / landing page. Multi-section marketing page (hero, what it is, how it works, story lineup, final CTA).
- **Story select screen**: choose from eleven parables after signing in. Each story has its own stat system, color accents, phase arc, and fixed + AI-generated scenes.
- **Google OAuth + JWT sessions**. Accounts persist across devices; `/api/auth/me` returns `{isAdmin, isBlocked, prefs}`.
- **Admin panel** (`ADMIN_EMAILS` env var gate):
  - Aggregate stats: players, games started, completed, completion rate, avg act count.
  - User table with last-seen timestamp, games played/completed, and block/unblock action.
- **Settings modal**: account info, narration autoplay toggle (persisted per user), sign out, admin panel link (admin only).
- **Header controls**: quick audio on/off toggle + settings gear on Title and Game screens.
- **Game telemetry**: `/api/game/start` and `/api/game/complete` record each run (story id, final stats, act count).
- **Richer journal**: entries carry `{text, phase, act, direction, choiceLabel}`. During play the sidebar shows the choice you made alongside the reflection; at the end, the journal groups by phase (Departure → Wild Living → Famine → …).
- **Blocked-user screen**: friendly notice on Landing when `/me` returns 403 blocked.

### Changed
- Generalized the game engine from a single Prodigal-Son codebase to a story-agnostic model: stats are `stat1/stat2/stat3` with per-story `statConfig`, and each story exposes its own `openingCard`, `getNextCard`, `getAIPhase`, and `phases[]`.
- Split backend prompts into `backend/lib/prompts/*.js`, one per story, with a shared scaffold in `shared.js`.
- Brand rename: *Gospel Stories* → **Told**.

### Fixed
- Landing page scroll — replaced flex centering on side panels with block layout + `touch-action: pan-y` (fixed a flex-overflow bug where tall content was clipped above the viewport and unreachable).

### Security
- `backend/data/*.db` and `backend/cache/` excluded from VCS; `.env` stays out of git.

---

## [0.1.0] — 2026-04-20

Initial prototype: single-story **The Return** (Prodigal Son), mobile card swipe + desktop layout, AI-generated scenes between fixed story beats, optional Kokoro TTS narration.
