import test from "node:test";
import assert from "node:assert/strict";
import { rankByAudioEnergy } from "../src/audio-highlights.js";

test("a passage with sustained louder audio is surfaced without changing its timestamps", () => {
  const clips = [
    { start: 0, end: 5, reason: "Review." },
    { start: 5, end: 10, reason: "Review." },
  ];
  const samples = new Float32Array(100).fill(0.1);
  samples.fill(0.4, 60, 80);
  const ranked = rankByAudioEnergy(clips, samples, 10);
  assert.equal(ranked[0].start, 5);
  assert.equal(ranked[0].end, 10);
  assert.match(ranked[0].reason, /louder audio/);
  assert.equal(clips[1].reason, "Review.");
});

test("silence and a brief isolated spike do not get presented as reactions", () => {
  const clips = [{ start: 0, end: 10, reason: "Review." }];
  assert.deepEqual(rankByAudioEnergy(clips, new Float32Array(100), 10), clips);
  const samples = new Float32Array(100).fill(0.1);
  samples.fill(0.4, 0, 10);
  assert.deepEqual(rankByAudioEnergy(clips, samples, 10), clips);
});
