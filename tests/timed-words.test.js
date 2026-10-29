import test from "node:test";
import assert from "node:assert/strict";
import { groupTimedWords } from "../src/timed-words.js";
import {
  validateSegments,
  createAss,
  timedCaptionWords,
} from "../shared/clips.js";
test("word model results survive validation and preserve actual timing for captions", () => {
  const groups = groupTimedWords(
    [
      { text: " hello", timestamp: [0.1, 0.3] },
      { text: " world.", timestamp: [1.2, 1.8] },
    ],
    3,
  );
  const [segment] = validateSegments(groups, 3);
  assert.equal(segment.text, "hello world.");
  assert.equal(segment.words.length, 2);
  const output = createAss([segment], 0, 3, "wordpop");
  assert.match(output, /0:00:00\.10,0:00:00\.30.*hello/);
  assert.match(output, /0:00:01\.20,0:00:01\.80.*world/);
});
test("edited captions fall back safely and invalid timestamps are discarded", () => {
  const segment = {
    start: 0,
    end: 3,
    text: "new words",
    words: [
      { start: 0, end: 1, text: "old" },
      { start: 1, end: 3, text: "words" },
    ],
  };
  assert.deepEqual(timedCaptionWords(segment), []);
  assert.equal(validateSegments([segment], 3)[0].words, undefined);
  const chunks = [
    { text: "bad", timestamp: [null, 1] },
    { text: "ok", timestamp: [0.5, 1] },
    { text: "backwards", timestamp: [0.1, 0.2] },
  ];
  assert.equal(groupTimedWords(chunks, 2)[0].text, "ok");
});
test("word highlight shows a three-word phrase and highlights the timed word", () => {
  const segment = {
    start: 0,
    end: 3,
    text: "one two three",
    words: [
      { text: "one", start: 0, end: 1 },
      { text: "two", start: 1, end: 2 },
      { text: "three", start: 2, end: 3 },
    ],
  };
  const events = createAss([segment], 0.5, 2.5, "highlight")
    .split("\n")
    .filter((line) => line.startsWith("Dialogue:"));
  assert.equal(events.length, 3);
  assert.match(events[0], /0:00:00\.00,0:00:00\.50/);
  assert.ok(events[1].includes("one {\\c&H00D9F5&}two{\\c&HFFFFFF&} three"));
  assert.match(events[2], /0:00:01\.50,0:00:02\.00/);
  const edited = createAss(
    [{ ...segment, text: "new words" }],
    0,
    3,
    "highlight",
  );
  assert.ok(edited.includes("{\\c&H00D9F5&}new"));
  assert.ok(!edited.includes("one"));
});
test("mixed-script browser captions switch fonts without accepting subtitle overrides", () => {
  const output = createAss(
    [{ start: 0, end: 2, text: "नमस्ते hello {\\bad}" }],
    0,
    2,
    "clean",
    "vertical",
    true,
  );
  assert.ok(
    output.includes(
      "{\\fnNoto Sans Devanagari}नमस्ते{\\fnNoto Sans} hello bad",
    ),
  );
  assert.ok(!output.includes("{\\bad}"));
});
