/**
 * Unit tests for the browser side detection rules and signal maths.
 * Run with: npm test   (Node's built in test runner, TypeScript stripped natively)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AudioRule, FaceRules, FACE_RULES, IdentityRule, LivenessChallenge, StaticVideoRule, TypingRule,
} from "../src/lib/proctor/detectors.ts";
import { averageDescriptor, descriptorDistance, median, pitchHz, rms, stdev } from "../src/lib/proctor/signals.ts";

const types = (events: { type: string }[]) => events.map((e) => e.type);

// ---------------------------------------------------------------- signals

test("rms and pitch detect a 200 Hz tone", () => {
  const rate = 16000;
  const frame = Array.from({ length: 2048 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 200 * i) / rate));
  assert.ok(Math.abs(rms(frame) - 0.3 / Math.SQRT2) < 0.01);
  assert.ok(Math.abs(pitchHz(frame, rate) - 200) < 10);
  assert.equal(pitchHz(new Array(2048).fill(0), rate), 0);
});

test("descriptor helpers", () => {
  assert.equal(descriptorDistance([0, 0], [3, 4]), 5);
  assert.deepEqual(averageDescriptor([[0, 2], [2, 4]]), [1, 3]);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(stdev([5, 5, 5]), 0);
});

// ---------------------------------------------------------------- face rules

test("a face missing for a moment is not reported", () => {
  const r = new FaceRules();
  const out = [0, 1000, 2000, 3000].flatMap((t) => r.update({ t, faceCount: 0, looking: false }));
  assert.deepEqual(out, []);
});

test("a face missing for 5 s is reported once", () => {
  const r = new FaceRules();
  const out = [];
  for (let t = 0; t <= 10_000; t += 500) out.push(...r.update({ t, faceCount: 0, looking: false }));
  assert.deepEqual(types(out), ["FACE_MISSING"]);
});

test("a second face must persist before it is reported", () => {
  const r = new FaceRules();
  assert.deepEqual(r.update({ t: 0, faceCount: 2, looking: true, secondFaceScore: 0.9 }), []);
  assert.deepEqual(r.update({ t: 500, faceCount: 1, looking: true }), []); // passer by
  const out = [];
  for (let t = 1000; t <= 1000 + FACE_RULES.multiFaceMs; t += 500) out.push(...r.update({ t, faceCount: 2, looking: true, secondFaceScore: 0.9 }));
  assert.deepEqual(types(out), ["MULTIPLE_FACES"]);
  assert.equal(out[0].confidence, 0.9);
});

test("multiple faces respect the cooldown", () => {
  const r = new FaceRules();
  const out = [];
  for (let t = 0; t <= 10_000; t += 500) out.push(...r.update({ t, faceCount: 2, looking: true }));
  assert.equal(out.length, 1);
});

test("looking away needs 3 s; short glances do not count", () => {
  const r = new FaceRules();
  assert.deepEqual([0, 1000, 2000].flatMap((t) => r.update({ t, faceCount: 1, looking: false })), []);
  assert.deepEqual(types(r.update({ t: 3000, faceCount: 1, looking: false })), ["LOOKING_AWAY"]);
});

test("frequent glances are reported after 6 real glances in 30 s", () => {
  const r = new FaceRules();
  const out = [];
  for (let i = 0; i < 6; i++) {
    out.push(...r.update({ t: i * 4000, faceCount: 1, looking: false }));
    out.push(...r.update({ t: i * 4000 + 1000, faceCount: 1, looking: false })); // eyes off screen for a second
    out.push(...r.update({ t: i * 4000 + 1500, faceCount: 1, looking: true }));
  }
  assert.deepEqual(types(out), ["FREQUENT_GLANCES"]);
});

test("eye tracking flicker while looking at the screen is not a glance", () => {
  const r = new FaceRules();
  const out = [];
  for (let i = 0; i < 40; i++) {
    out.push(...r.update({ t: i * 700, faceCount: 1, looking: false }));
    out.push(...r.update({ t: i * 700 + 200, faceCount: 1, looking: true }));
  }
  assert.deepEqual(types(out), []);
});

// ---------------------------------------------------------------- identity and liveness

test("identity builds a reference, then needs 3 misses in a row", () => {
  const r = new IdentityRule(descriptorDistance, averageDescriptor);
  for (let i = 0; i < 5; i++) r.update(i, [0, 0]);
  assert.equal(r.status, "verified");
  assert.deepEqual(r.update(10, [1, 0]), []);
  assert.deepEqual(r.update(11, [0.1, 0]), []); // match resets the count
  r.update(12, [1, 0]);
  r.update(13, [1, 0]);
  const out = r.update(14, [1, 0]);
  assert.deepEqual(types(out), ["IDENTITY_MISMATCH"]);
  assert.ok(out[0].confidence <= 0.8);
  assert.equal(r.status, "mismatch");
});

test("a frozen picture is suspected only after a full minute without blinks or motion", () => {
  const r = new StaticVideoRule();
  const out = [];
  for (let t = 0; t <= 61_000; t += 500) out.push(...r.update(t, { x: 100, y: 100 }, 0.3));
  assert.deepEqual(types(out), ["STATIC_VIDEO_SUSPECTED"]);
  const live = new StaticVideoRule();
  const none = [];
  for (let t = 0; t <= 61_000; t += 500) none.push(...live.update(t, { x: 100 + (t % 3000 === 0 ? 4 : 0), y: 100 }, t === 30_000 ? 0.1 : 0.3));
  assert.deepEqual(none, []);
});

test("liveness challenge passes with both turns and a blink, fails on timeout", () => {
  const c = new LivenessChallenge(0, 10_000);
  assert.equal(c.update(100, -0.4, 0.3), "running");
  assert.equal(c.update(200, 0.4, 0.3), "running");
  assert.equal(c.update(300, 0, 0.1), "passed");
  assert.equal(new LivenessChallenge(0, 10_000).update(11_000, 0, 0.3), "failed");
});

// ---------------------------------------------------------------- audio

const speech = { rms: 0.1, pitch: 150, facePresent: true };

test("the candidate's own speech is never flagged", () => {
  const r = new AudioRule();
  const out = [];
  for (let t = 0; t < 10_000; t += 100) out.push(...r.update({ t, ...speech, novaSpeaking: false, mouthMoving: true }));
  assert.deepEqual(out, []);
  assert.equal(r.status, "candidate");
});

test("Nova's own voice and its echo are ignored", () => {
  const r = new AudioRule();
  const out = [];
  for (let t = 0; t < 5000; t += 100) out.push(...r.update({ t, ...speech, novaSpeaking: true, mouthMoving: false }));
  for (let t = 5000; t < 5900; t += 100) out.push(...r.update({ t, ...speech, novaSpeaking: false, mouthMoving: false }));
  assert.deepEqual(out, []);
});

test("speech with still lips becomes background speech, or a second voice when pitch differs", () => {
  const r = new AudioRule();
  for (let t = 0; t < 2000; t += 100) r.update({ t, ...speech, novaSpeaking: false, mouthMoving: true }); // baseline 150 Hz
  const out = [];
  for (let t = 2000; t < 4000; t += 100) out.push(...r.update({ t, rms: 0.1, pitch: 260, facePresent: true, novaSpeaking: false, mouthMoving: false }));
  assert.deepEqual(types(out), ["SECOND_VOICE"]);

  const fresh = new AudioRule();
  const bg = [];
  for (let t = 0; t < 2000; t += 100) bg.push(...fresh.update({ t, ...speech, novaSpeaking: false, mouthMoving: false }));
  assert.deepEqual(types(bg), ["BACKGROUND_SPEECH"]);
  assert.ok(bg[0].confidence < 0.6);
});

test("speech is not attributed when the face is not visible", () => {
  const r = new AudioRule();
  const out = [];
  for (let t = 0; t < 5000; t += 100) out.push(...r.update({ t, ...speech, facePresent: false, novaSpeaking: false, mouthMoving: false }));
  assert.deepEqual(out, []);
});

// ---------------------------------------------------------------- typing

test("normal typing is fine; a large insert is a weak signal", () => {
  const r = new TypingRule();
  const normal = [];
  for (let t = 0; t < 5000; t += 200) normal.push(...r.update(t, 1));
  assert.deepEqual(normal, []);
  const burst = r.update(6000, 120);
  assert.deepEqual(types(burst), ["UNUSUAL_TYPING"]);
  assert.ok(burst[0].confidence < 0.5);
});
