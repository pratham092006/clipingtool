import test from "node:test";
import assert from "node:assert/strict";
import { findTranscriptMoments } from "../src/moment-search.js";
test("finds matching speech and creates bounded editable clips", () => {
  const segments = [
    { start: 2, end: 5, text: "A useful tip for creators" },
    { start: 55, end: 59, text: "Another TIP for creators" },
    { start: 98, end: 100, text: "Final example" },
  ];
  const matches = findTranscriptMoments(segments, 100, " tip ", 45);
  assert.equal(matches.length, 2);
  assert.equal(matches[0].start, 0);
  assert.equal(matches[0].end, 45);
  assert.equal(matches[1].start, 50);
  assert.equal(matches[1].matchTime, 55);
  assert.equal(findTranscriptMoments(segments, 100, "unknown").length, 0);
  assert.equal(findTranscriptMoments(segments, 100, "").length, 0);
  const end = findTranscriptMoments(segments, 100, "final", 45)[0];
  assert.equal(end.end, 100);
  assert.equal(end.start, 55);
});
test("keeps search clips within short recordings and export duration limits", () => {
  const segments = [{ start: 1, end: 2, text: "Topic" }];
  const short = findTranscriptMoments(segments, 10, "topic", 75)[0];
  assert.equal(short.start, 0);
  assert.equal(short.end, 10);
  const long = findTranscriptMoments(segments, 300, "topic", 300)[0];
  assert.equal(long.end - long.start, 90);
});
