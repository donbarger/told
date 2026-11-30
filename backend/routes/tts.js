// /api/tts — one line of a story → WAV.
//   GET  /api/tts/health            public; the page shows the Listen button only if ok
//   POST /api/tts/sign              signed-in; { text, storyId } → { url } the <audio> can play
//   GET  /api/tts?text=&story=&sig= what the <audio> element plays (signature required)
//   POST /api/tts                   legacy, signed-in; body { text, storyId } → audio/wav
//
// lib/tts.js picks the provider (Gemini through OpenRouter, Kokoro as the fallback), the
// voice and the story's delivery mood. The client names a story, never a voice or a mood.

import express from 'express';
import { requireAuth } from '../lib/auth.js';
import {
  signText,
  verifyTextSig,
  storyKey,
  MAX_TEXT_CHARS,
  synthesize,
  ttsConfigured,
  health,
} from '../lib/tts.js';

const router = express.Router();

router.get('/health', async (_req, res) => {
  const h = await health();
  return res.status(h.ok ? 200 : 503).json(h);
});

// Core handler — used by both GET and POST entry points.
async function serveTts(rawText, storyId, res) {
  if (!rawText) return res.status(400).json({ error: 'text required' });
  if (rawText.length > MAX_TEXT_CHARS) return res.status(413).json({ error: `text exceeds ${MAX_TEXT_CHARS} chars` });
  if (!ttsConfigured()) return res.status(503).json({ error: 'TTS not configured' });

  let out;
  try {
    out = await synthesize(rawText, storyId);
  } catch (err) {
    console.error('[tts]', err?.message);
    const timedOut = err?.name === 'AbortError';
    return res.status(timedOut ? 504 : 503).json({ error: timedOut ? 'TTS timed out' : 'TTS unavailable' });
  }

  res.set('Content-Type', 'audio/wav');
  res.set('Accept-Ranges', 'bytes');
  // Primary audio is final for this URL, so the browser may keep it for a year. Fallback
  // audio is not: the same URL should get Gemini once it is back, so the browser must not
  // keep the Kokoro voice for that line.
  res.set('Cache-Control', out.fallback ? 'no-store' : 'public, max-age=31536000, immutable');
  res.set('X-TTS-Cache', out.cached ? 'hit' : 'miss');
  res.set('X-TTS-Provider', out.provider);
  return res.sendFile(out.path, { dotfiles: 'deny' }, (err) => {
    if (err && !res.headersSent) res.status(500).end();
  });
}

// Mint a playable URL for one line. Signed-in players only; this is the gate.
router.post('/sign', requireAuth, (req, res) => {
  const text  = String(req.body?.text || '').trim();
  const story = storyKey(req.body?.storyId);
  if (!text) return res.status(400).json({ error: 'text required' });
  if (text.length > MAX_TEXT_CHARS) return res.status(413).json({ error: `text exceeds ${MAX_TEXT_CHARS} chars` });
  const qs = new URLSearchParams({ text, story, sig: signText(text, story) });
  return res.json({ url: `/api/tts?${qs}` });
});

// What the <audio> element plays. Only a URL minted by /sign is honored: the
// signature is checked before anything else, so an anonymous caller learns nothing
// and costs nothing.
router.get('/', async (req, res) => {
  const text  = String(req.query.text || '').trim();
  const story = String(req.query.story || '');
  if (!verifyTextSig(text, story, req.query.sig)) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  return serveTts(text, story, res);
});

// Legacy body-based entry point. fetch() can send the Bearer header, so it just
// requires sign-in.
router.post('/', requireAuth, async (req, res) => {
  const text = String(req.body?.text || '').trim();
  return serveTts(text, storyKey(req.body?.storyId), res);
});

export default router;
