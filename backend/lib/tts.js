// Shared TTS helpers: provider chain, disk cache, signed URLs, and a background
// pre-generate hook the game routes fire-and-forget after returning a card.
//
// The HTTP endpoints (routes/tts.js) wrap this for client-facing requests;
// the game route uses pregenerate() to warm the cache before the client asks.
//
// Providers, in order:
//   1. gemini  — Gemini 3.8 Flash-Lite TTS through OpenRouter, voice Kore, with the
//                story's delivery mood in `instructions`. Primary.
//   2. kokoro  — the self-hosted Kokoro server (TTS_SERVER_URL, the Mac Studio over
//                Tailscale). Used only when Gemini is unconfigured or fails.
//
// Cache rules (one file per line, cache/tts/<sha256>.wav):
//   - The Gemini key covers provider + model + voice + mood + text, so changing any of
//     them can never serve stale audio. It is a different key format from Kokoro's.
//   - Kokoro audio is cached under Kokoro's own key: the same `voice::text` format the
//     app has always used, so the existing Kokoro cache keeps serving as the fallback.
//   - A fallback never writes under the Gemini key. The next request for that line tries
//     Gemini again, so one outage cannot pin the Kokoro voice to a line for good.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NARRATION_MOODS } from './prompts/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// TOLD_TTS_CACHE_DIR lets the tests use a scratch directory instead of the real cache.
export const CACHE_DIR = process.env.TOLD_TTS_CACHE_DIR || path.join(__dirname, '..', 'cache', 'tts');
fs.mkdirSync(CACHE_DIR, { recursive: true });

export const REQUEST_TIMEOUT_MS = 60_000;
export const MAX_TEXT_CHARS     = 1800;

// ── Gemini through OpenRouter ───────────────────────────────────────────────
export const GEMINI_MODEL = 'google/gemini-3.8-flash-lite-tts';
export const GEMINI_VOICE = 'Kore';
const OPENROUTER_SPEECH_URL = 'https://openrouter.ai/api/v1/audio/speech';
const PCM_SAMPLE_RATE = 24000; // response_format "pcm": 16-bit mono little-endian at 24 kHz

// OpSec (CLAUDE_SECURITY.md): OpenRouter IGNORES provider.only on /audio/speech, so a pin
// cannot keep narration text off a host we have not approved. The only enforcement left
// is never sending the request. Only closed, maker-served models go on this list.
//   google/gemini-3.8-flash-lite-tts  endpoints Google AI Studio + Google Vertex only,
//                                     checked 2026-11-29 via
//                                     /api/v1/models/google/gemini-3.8-flash-lite-tts/endpoints
// Re-verify before adding anything. Nothing outside this set is ever sent to /audio/speech.
export const SPEECH_MODELS_ALLOWED = new Set([GEMINI_MODEL]);

export function assertSpeechModelAllowed(model) {
  if (SPEECH_MODELS_ALLOWED.has(String(model || ''))) return;
  throw new Error(`refused TTS model ${model || '(none)'}: OpenRouter ignores provider.only on ` +
    '/audio/speech, and it is not on the allow-list of maker-served models');
}

// ── Kokoro (fallback) ───────────────────────────────────────────────────────
export const KOKORO_VOICE = process.env.HF_TTS_VOICE || 'am_michael';

// ── Moods ───────────────────────────────────────────────────────────────────
// Every line gets the same base direction plus its story's mood. The mood is looked up
// here from the story id; a client only ever names a story, never instruction text.
const BASE_DIRECTION = 'Read as a reverent narrator at a natural storytelling pace. Never theatrical.';
const DEFAULT_MOOD   = 'Warm, steady storyteller.';
export const DEFAULT_STORY = 'default';

/** A story id from the client, reduced to one the server knows (or 'default'). */
export function storyKey(storyId) {
  const id = String(storyId || '');
  return Object.hasOwn(NARRATION_MOODS, id) ? id : DEFAULT_STORY;
}

/** The full `instructions` string Gemini receives for a story. */
export function instructionsFor(storyId) {
  const key = storyKey(storyId);
  return `${BASE_DIRECTION} ${key === DEFAULT_STORY ? DEFAULT_MOOD : NARRATION_MOODS[key]}`;
}

// Pronunciation normalization — keep in sync with anything that derives the
// cache key. Must run before any key is derived.
export function normalizeForSpeech(input) {
  let s = String(input || '');
  s = s.replace(/\b911\b/g, 'nine one one');
  s = s.replace(/\b9\/11\b/g, 'nine eleven');
  return s;
}

/** Kokoro's cache key. The original format, unchanged, so the existing cache still hits. */
export function hashKey(text, voice) {
  return crypto.createHash('sha256').update(`${voice}::${text}`).digest('hex');
}

/** Gemini's cache key: everything that changes the audio. */
export function geminiKey(text, storyId, { model = GEMINI_MODEL, voice = GEMINI_VOICE } = {}) {
  const parts = ['gemini', model, voice, instructionsFor(storyId), text];
  return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

const fileFor = (key) => path.join(CACHE_DIR, `${key}.wav`);

export const geminiConfigured = () => !!process.env.OPENROUTER_API_KEY;
export const kokoroConfigured = () => !!process.env.TTS_SERVER_URL;
export const ttsConfigured    = () => geminiConfigured() || kokoroConfigured();

// ── Signed narration URLs (told#3) ──────────────────────────────────────────
// GET /api/tts is played by an <audio> element, which cannot send the Bearer
// header told authenticates with. So instead of being open, the URL carries an
// HMAC of exactly the story and text it may speak, minted by an authenticated
// POST /api/tts/sign. A stranger cannot make it say anything new or grow the
// cache; a leaked URL can only replay one line someone signed in to request.
// The voice, model and mood are not in the URL at all: the server fixes them.
// Deterministic on purpose: the same line always gets the same URL, so the
// browser's year-long immutable cache keeps working.
const signingKey = () =>
  `told-tts-url:${process.env.JWT_SECRET || 'prodigal-dev-secret-change-in-prod'}`;

export function signText(text, storyId) {
  return crypto.createHmac('sha256', signingKey())
    .update(`${storyKey(storyId)}::${normalizeForSpeech(text)}`).digest('base64url');
}

export function verifyTextSig(text, storyId, sig) {
  if (typeof sig !== 'string' || !sig) return false;
  const want = Buffer.from(signText(text, storyId));
  const got  = Buffer.from(sig);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// ── Provider calls ──────────────────────────────────────────────────────────

/** Wrap raw 16-bit mono PCM in a WAV header so <audio> can play it. */
export function pcmToWav(pcm, sampleRate = PCM_SAMPLE_RATE) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);  h.writeUInt32LE(36 + pcm.length, 4);  h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function fetchWithTimeout(url, init) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal });
    // The body is read inside the timeout too.
    const buf = Buffer.from(await r.arrayBuffer());
    return { r, buf };
  } finally {
    clearTimeout(t);
  }
}

// OpenRouter returns the whole clip at once (measured 2026-11-29: first byte ≈ last byte,
// ~4-6s for 20-40s of audio), so there is nothing to gain by streaming it through.
async function fetchGemini(text, storyId) {
  assertSpeechModelAllowed(GEMINI_MODEL);
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error('OpenRouter not configured');
  const { r, buf } = await fetchWithTimeout(OPENROUTER_SPEECH_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: GEMINI_MODEL,
      voice: GEMINI_VOICE,
      input: text,
      // The mood MUST go here. Put in `input`, the model reads it aloud.
      instructions: instructionsFor(storyId),
      response_format: 'pcm',
    }),
  });
  if (!r.ok) throw new Error(`openrouter ${r.status}`);
  const ctype = r.headers.get('content-type') || '';
  if (!ctype.startsWith('audio/pcm')) throw new Error(`openrouter returned ${ctype || 'no content-type'}`);
  if (buf.length < 2 || buf.length % 2) throw new Error(`openrouter returned ${buf.length} bytes of PCM`);
  return pcmToWav(buf);
}

async function fetchKokoro(text) {
  const upstream = process.env.TTS_SERVER_URL;
  if (!upstream) throw new Error('Kokoro not configured');
  const { r, buf } = await fetchWithTimeout(`${upstream.replace(/\/$/, '')}/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice: KOKORO_VOICE }),
  });
  if (!r.ok) throw new Error(`kokoro ${r.status}`);
  if (!buf.length) throw new Error('kokoro returned no audio');
  return buf;
}

// Atomic write: tmp file then rename. Last write wins; both are valid WAVs.
function writeCache(file, buf) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(tmp, buf);
  try { fs.renameSync(tmp, file); } catch { try { fs.unlinkSync(tmp); } catch {} }
}

// One call per (provider, key) at a time, shared by pregenerate and the HTTP path,
// so a player tapping Listen while the pre-render is in flight never pays twice.
const _inflight = new Map();
function once(key, fn) {
  if (_inflight.has(key)) return _inflight.get(key);
  const p = fn().finally(() => _inflight.delete(key));
  _inflight.set(key, p);
  return p;
}

// Test seam: lets the tests swap the network calls without a server.
export const _providers = { gemini: fetchGemini, kokoro: fetchKokoro };

/**
 * Produce the WAV for one line of a story. Resolves with
 *   { path, provider: 'gemini' | 'kokoro', cached, fallback }
 * where `fallback` is true when Gemini was wanted but Kokoro answered.
 * Rejects only when no provider could produce audio.
 */
export async function synthesize(rawText, storyId) {
  const text = normalizeForSpeech(String(rawText || '').trim());
  let geminiError = null;

  if (geminiConfigured()) {
    const file = fileFor(geminiKey(text, storyId));
    if (fs.existsSync(file)) return { path: file, provider: 'gemini', cached: true, fallback: false };
    try {
      await once(`gemini:${file}`, async () => writeCache(file, await _providers.gemini(text, storyId)));
      return { path: file, provider: 'gemini', cached: false, fallback: false };
    } catch (err) {
      geminiError = err;
      console.warn('[tts] gemini failed, falling back to kokoro:', err.message);
    }
  }

  if (!kokoroConfigured()) {
    throw geminiError || new Error('TTS not configured');
  }
  const file = fileFor(hashKey(text, KOKORO_VOICE));
  const fallback = geminiConfigured();
  if (fs.existsSync(file)) return { path: file, provider: 'kokoro', cached: true, fallback };
  await once(`kokoro:${file}`, async () => writeCache(file, await _providers.kokoro(text)));
  return { path: file, provider: 'kokoro', cached: false, fallback };
}

// Fire-and-forget cache warmer. Safe to call multiple times for the same text.
// Used by /api/game/next to render the audio in parallel with the client
// receiving the scene prose, so by the time NarrationButton requests it, the
// file is on disk (cache HIT, ~0.2s).
export function pregenerate(text, storyId) {
  if (!text) return;
  const raw = String(text).trim();
  if (!raw || raw.length > MAX_TEXT_CHARS) return;
  if (!ttsConfigured()) return;
  synthesize(raw, storyId).catch((err) => { console.warn('[tts.pregenerate]', err.message); });
}

// ── Health ──────────────────────────────────────────────────────────────────
// Told hides the narration button when health fails, so it reports available when
// EITHER provider works. Gemini is checked with OpenRouter's free key lookup (no audio
// is generated), cached briefly because every page load asks.
let _geminiHealth = { at: 0, ok: false, reason: null };
const HEALTH_TTL_MS = 60_000;

async function checkGemini() {
  if (!geminiConfigured()) return { ok: false, reason: 'not configured' };
  if (Date.now() - _geminiHealth.at < HEALTH_TTL_MS) return _geminiHealth;
  let result;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3500);
    const r = await fetch('https://openrouter.ai/api/v1/key', {
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` },
      signal: ctrl.signal,
    });
    clearTimeout(t);
    result = r.ok ? { ok: true, reason: null } : { ok: false, reason: `openrouter ${r.status}` };
  } catch (err) {
    result = { ok: false, reason: err.name === 'AbortError' ? 'timeout' : err.message };
  }
  _geminiHealth = { at: Date.now(), ...result };
  return _geminiHealth;
}

async function checkKokoro() {
  const url = process.env.TTS_SERVER_URL;
  if (!url) return { ok: false, reason: 'not configured' };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3500);
    const r = await fetch(`${url.replace(/\/$/, '')}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    return r.ok ? { ok: true, reason: null } : { ok: false, reason: `kokoro ${r.status}` };
  } catch (err) {
    return { ok: false, reason: err.name === 'AbortError' ? 'timeout' : err.message };
  }
}

export async function health() {
  const [gemini, kokoro] = await Promise.all([checkGemini(), checkKokoro()]);
  return {
    ok: gemini.ok || kokoro.ok,
    primary: gemini.ok ? 'gemini' : kokoro.ok ? 'kokoro' : null,
    gemini: { ok: gemini.ok, ...(gemini.reason && { reason: gemini.reason }) },
    kokoro: { ok: kokoro.ok, ...(kokoro.reason && { reason: kokoro.reason }) },
  };
}

/** Tests only: forget the cached Gemini health result. */
export function _resetHealthCache() { _geminiHealth = { at: 0, ok: false, reason: null }; }
