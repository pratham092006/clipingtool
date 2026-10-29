import test from "node:test";
import assert from "node:assert/strict";
import {
  suggestClips,
  validateSegments,
  createAss,
  toSrt,
  assTime,
} from "../server/clips.js";
import { parseSrt } from "../src/subtitles.js";
test("recommendations remain in source bounds and do not duplicate the same passage", () => {
  const segments = Array.from({ length: 60 }, (_, i) => ({
    start: i * 5,
    end: (i + 1) * 5,
    text: `${i % 5 === 0 ? "Why this matters:" : "Here is"} an example of a complete idea.`,
  }));
  const clips = suggestClips(segments, 300, 45, 5);
  assert.equal(clips.length, 5);
  for (const c of clips) {
    assert.ok(c.start >= 0 && c.end <= 300 && c.end > c.start);
    for (const d of clips.filter((d) => d !== c))
      assert.ok(
        Math.max(0, Math.min(c.end, d.end) - Math.max(c.start, d.start)) <=
          Math.min(c.end - c.start, d.end - d.start) * 0.25,
      );
  }
});
test("suggestions prefer sentence and pause boundaries over a mid-sentence cut", () => {
  const clips = suggestClips(
    [
      { start: 0, end: 5, text: "This is a first part." },
      { start: 5, end: 10, text: "And this continues" },
      { start: 10, end: 15, text: "with more detail" },
      { start: 15, end: 20, text: "and a conclusion." },
      { start: 22, end: 27, text: "A new idea begins." },
      { start: 27, end: 32, text: "The second part follows." },
      { start: 32, end: 37, text: "This ends the explanation." },
    ],
    37,
    15,
    2,
  );
  assert.equal(clips[0].start, 0);
  assert.equal(clips[0].end, 20);
  assert.match(clips[0].reason, /pause or sentence boundary/);
});
test("timestamp validation rejects invalid, unordered and out-of-bounds captions", () => {
  for (const segments of [
    [{ start: -1, end: 2, text: "a" }],
    [{ start: 0, end: Infinity, text: "a" }],
    [
      { start: 4, end: 5, text: "a" },
      { start: 2, end: 3, text: "b" },
    ],
    [{ start: 0, end: 12, text: "a" }],
  ])
    assert.throws(() => validateSegments(segments, 10));
  assert.deepEqual(
    validateSegments([{ start: 0, end: 2, text: " hello " }], 10),
    [{ start: 0, end: 2, text: "hello" }],
  );
});
test("ASS output clips timestamps, removes override injection and wraps long captions", () => {
  const result = createAss(
    [
      {
        start: 10,
        end: 16,
        text: "one two three four five six seven eight {\\pos(0,0)}",
      },
    ],
    12,
    15,
  );
  assert.match(result, /0:00:00\.00/);
  assert.match(result, /0:00:03\.00/);
  assert.ok(!result.includes("{\\pos"));
  assert.equal((result.match(/Dialogue:/g) || []).length, 2);
  assert.equal(assTime(59.999), "0:01:00.00");
});
test("SRT export is relative to clip and import roundtrips", () => {
  const srt = toSrt(
    [
      { start: 2, end: 5, text: "Hello." },
      { start: 6, end: 9, text: "World." },
    ],
    3,
    8,
  );
  assert.match(srt, /00:00:00,000 --> 00:00:02,000/);
  assert.deepEqual(parseSrt(srt), [
    { start: 0, end: 2, text: "Hello." },
    { start: 3, end: 5, text: "World." },
  ]);
  assert.throws(() => parseSrt("not subtitles"));
});
test("trimming does not squeeze later caption groups into the beginning of a clip", () => {
  const result = createAss(
    [
      {
        start: 0,
        end: 10,
        text: "one two three four five six seven eight nine ten eleven twelve thirteen fourteen",
      },
    ],
    0,
    2,
  );
  assert.equal((result.match(/Dialogue:/g) || []).length, 1);
  assert.ok(result.includes("one two three four five six seven"));
  assert.ok(!result.includes("eight nine"));
  assert.ok(result.includes("0:00:02.00"));
});
test("short recordings produce a reviewable candidate instead of invented extra clips", () => {
  const clips = suggestClips(
    [{ start: 0, end: 4, text: "A short thought." }],
    4,
    45,
    5,
  );
  assert.equal(clips.length, 1);
  assert.equal(clips[0].end, 4);
});

test("long sparse transcripts still produce an exportable fallback", () => {
  const clips = suggestClips(
    [{ start: 3, end: 300, text: "A long unbroken segment." }],
    300,
    45,
    10,
  );
  assert.equal(clips.length, 1);
  assert.equal(clips[0].start, 3);
  assert.equal(clips[0].end, 93);
  assert.match(clips[0].reason, /Sparse transcript/);
});
test("long sources can offer up to ten distinct suggestions", () => {
  const segments = Array.from({ length: 180 }, (_, i) => ({
    start: i * 5,
    end: (i + 1) * 5,
    text: `Why this matters: example ${i}.`,
  }));
  const clips = suggestClips(segments, 900, 45, 10);
  assert.equal(clips.length, 10);
  for (const clip of clips) assert.ok(clip.end - clip.start <= 90);
});

test("word pop captions show timed individual words and respect trimming", () => {
  const result = createAss(
    [{ start: 0, end: 4, text: "One two three four" }],
    1,
    3,
    "wordpop",
  );
  const lines = result
    .split("\n")
    .filter((line) => line.startsWith("Dialogue:"));
  assert.equal(lines.length, 2);
  assert.match(lines[0], /0:00:00\.00,0:00:01\.00.*two$/);
  assert.match(lines[1], /0:00:01\.00,0:00:02\.00.*three$/);
  assert.ok(
    !lines.some((line) => line.endsWith("One") || line.endsWith("four")),
  );
});
