// Narration provider chain: Gemini through OpenRouter first, Kokoro as the fallback.
//
// No network. The provider calls are swapped for stubs through lib/tts.js's `_providers` seam,
// and the one test that runs the real Gemini request builder stubs globalThis.fetch. The cache is
// a scratch directory, never backend/cache/tts.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'told-tts-'));
process.env.TOLD_TTS_CACHE_DIR = TMP;
process.env.OPENROUTER_API_KEY = 'test-not-a-real-key';
process.env.TTS_SERVER_URL = 'http://kokoro.invalid';
process.env.JWT_SECRET = 'ci-only-not-a-real-secret';

const tts = await import('../lib/tts.js');
const { PROMPTS, NARRATION_MOODS } = await import('../lib/prompts/index.js');
const { default: ttsRouter } = await import('../routes/tts.js');

const realGemini = tts._providers.gemini;
const WAV = (tag) => tts.pcmToWav(Buffer.from(tag.padEnd(64, '.')));
const calls = { gemini: 0, kokoro: 0 };
let geminiFails = false;

beforeEach(() => {
  calls.gemini = 0; calls.kokoro = 0; geminiFails = false;
  for (const f of fs.readdirSync(TMP)) fs.rmSync(path.join(TMP, f));
  tts._providers.gemini = async () => {
    calls.gemini += 1;
    if (geminiFails) throw new Error('openrouter 502');
    return WAV('gemini');
  };
  tts._providers.kokoro = async () => { calls.kokoro += 1; return WAV('kokoro'); };
});
after(() => {
  tts._providers.gemini = realGemini;
  fs.rmSync(TMP, { recursive: true, force: true });
});

// ── Moods ────────────────────────────────────────────────────────────────────────────────────
test('every story has a short mood, and the mood reaches the instructions', () => {
  assert.deepEqual(Object.keys(NARRATION_MOODS).sort(), Object.keys(PROMPTS).sort(),
    'a story without a mood would quietly narrate with the default');
  for (const [id, mood] of Object.entries(NARRATION_MOODS)) {
    assert.ok(mood.length > 10 && mood.length < 120, `${id}: one short sentence`);
    assert.ok(tts.instructionsFor(id).includes(mood), `${id}: mood must be in the instructions`);
  }
  assert.equal(tts.storyKey('not-a-story'), 'default');
  assert.equal(tts.instructionsFor('not-a-story'), tts.instructionsFor(undefined));
});

// ── Cache key ────────────────────────────────────────────────────────────────────────────────
test('the cache key changes with the mood, the model, the voice and the provider', () => {
  const line = 'Your father is running down the road toward you.';
  const k = tts.geminiKey(line, 'prodigal');
  assert.equal(tts.geminiKey(line, 'prodigal'), k, 'deterministic');
  assert.notEqual(tts.geminiKey(line, 'elder'), k, 'another story = another mood = another file');
  assert.notEqual(tts.geminiKey(line, 'prodigal', { model: 'google/other-tts' }), k);
  assert.notEqual(tts.geminiKey(line, 'prodigal', { voice: 'Puck' }), k);
  assert.notEqual(tts.hashKey(line, tts.KOKORO_VOICE), k, 'Kokoro and Gemini never share a file');
  assert.notEqual(tts.hashKey(line, tts.GEMINI_VOICE), k);
});

// ── Provider chain ───────────────────────────────────────────────────────────────────────────
test('Gemini answers first and is cached under its own key', async () => {
  const a = await tts.synthesize('A line.', 'prodigal');
  assert.equal(a.provider, 'gemini');
  assert.equal(a.fallback, false);
  assert.equal(path.basename(a.path), `${tts.geminiKey('A line.', 'prodigal')}.wav`);
  const b = await tts.synthesize('A line.', 'prodigal');
  assert.equal(b.cached, true);
  assert.equal(calls.gemini, 1, 'a cache hit must not call OpenRouter again');
  assert.equal(calls.kokoro, 0);
});

test('when OpenRouter errors, Kokoro answers, and the fallback is not cached under the Gemini key', async () => {
  geminiFails = true;
  const r = await tts.synthesize('A line.', 'prodigal');
  assert.equal(r.provider, 'kokoro');
  assert.equal(r.fallback, true);
  assert.equal(calls.kokoro, 1);
  const geminiFile = path.join(TMP, `${tts.geminiKey('A line.', 'prodigal')}.wav`);
  assert.equal(fs.existsSync(geminiFile), false, 'fallback audio must never sit under the Gemini key');
  assert.equal(path.basename(r.path), `${tts.hashKey('A line.', tts.KOKORO_VOICE)}.wav`,
    'Kokoro keeps its own (original) key, so the existing Kokoro cache still serves');

  // Gemini is back: the same line must go to Gemini, not keep the Kokoro voice.
  geminiFails = false;
  const again = await tts.synthesize('A line.', 'prodigal');
  assert.equal(again.provider, 'gemini');
  assert.equal(calls.gemini, 2, 'Gemini is retried on the next request');
  assert.ok(fs.existsSync(geminiFile));
});

test('a concurrent request and pre-render share one OpenRouter call', async () => {
  const [a, b] = await Promise.all([tts.synthesize('Same line.', 'well'), tts.synthesize('Same line.', 'well')]);
  assert.equal(a.path, b.path);
  assert.equal(calls.gemini, 1);
});

test('with neither provider working, synthesize rejects', async () => {
  geminiFails = true;
  tts._providers.kokoro = async () => { throw new Error('kokoro down'); };
  await assert.rejects(tts.synthesize('A line.', 'prodigal'), /kokoro down/);
});

// ── OpSec: what may be sent to /audio/speech ─────────────────────────────────────────────────
test('the speech allow-list refuses every model but the maker-served Gemini one', () => {
  assert.doesNotThrow(() => tts.assertSpeechModelAllowed('google/gemini-3.8-flash-lite-tts'));
  for (const m of ['hexgrad/kokoro-82m', 'qwen/qwen3-tts', 'openai/gpt-4o-mini-tts',
    'google/gemini-3.8-flash-tts', '~google/gemini-latest', '', undefined]) {
    assert.throws(() => tts.assertSpeechModelAllowed(m), /refused TTS model/, String(m));
  }
  assert.deepEqual([...tts.SPEECH_MODELS_ALLOWED], ['google/gemini-3.8-flash-lite-tts']);
});

test('the real Gemini request puts the mood in instructions, never in the spoken input', async () => {
  const origFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = { url, body: JSON.parse(init.body), auth: init.headers.Authorization };
    return new Response(Buffer.alloc(480), { status: 200, headers: { 'Content-Type': 'audio/pcm;rate=24000;channels=1' } });
  };
  try {
    const wav = await realGemini('Your father is running.', 'prodigal');
    assert.equal(sent.url, 'https://openrouter.ai/api/v1/audio/speech');
    assert.equal(sent.body.model, 'google/gemini-3.8-flash-lite-tts');
    assert.equal(sent.body.voice, 'Kore');
    assert.equal(sent.body.input, 'Your father is running.', 'input is the line and nothing else');
    assert.equal(sent.body.instructions, tts.instructionsFor('prodigal'));
    assert.equal(sent.body.response_format, 'pcm');
    assert.equal(wav.subarray(0, 4).toString(), 'RIFF');
    assert.equal(wav.readUInt32LE(24), 24000, 'sample rate in the WAV header');
    assert.equal(wav.length, 44 + 480);

    // A non-audio reply (an error page with a 200) is a failure, not a WAV of JSON.
    globalThis.fetch = async () => new Response('{"error":"x"}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(realGemini('x', 'prodigal'), /returned application\/json/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ── HTTP: what the browser is allowed to keep ────────────────────────────────────────────────
test('the browser may keep Gemini audio for a year, but never fallback audio', async () => {
  const app = express();
  app.use('/api/tts', ttsRouter);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const url = (text) => `${base}/api/tts?${new URLSearchParams({ text, story: 'prodigal', sig: tts.signText(text, 'prodigal') })}`;
  try {
    geminiFails = true;
    const fb = await fetch(url('Fallback line.'));
    assert.equal(fb.status, 200);
    assert.equal(fb.headers.get('x-tts-provider'), 'kokoro');
    assert.equal(fb.headers.get('cache-control'), 'no-store');

    geminiFails = false;
    const ok = await fetch(url('Fallback line.'));
    assert.equal(ok.headers.get('x-tts-provider'), 'gemini');
    assert.match(ok.headers.get('cache-control'), /immutable/);
    assert.equal(ok.headers.get('content-type'), 'audio/wav');
  } finally {
    await new Promise((r) => server.close(r));
  }
});
