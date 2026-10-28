import test from "node:test";
import assert from "node:assert/strict";
import {
  cropFocus,
  smoothTrack,
  trackFocusAt,
  trackExpression,
} from "../src/face-track.js";
test("face positions map to crop and remain within bounds", () => {
  assert.equal(cropFocus(0, 1920, 1080, "vertical"), 0);
  assert.equal(cropFocus(1920, 1920, 1080, "vertical"), 1);
  assert.equal(cropFocus(960, 1920, 1080, "vertical"), 0.5);
  assert.equal(cropFocus(10, 1920, 1080, "landscape"), 0.5);
});
test("tracking smooths movement, holds missing faces and interpolates", () => {
  const points = smoothTrack(
    [
      { time: 0, focus: 0 },
      { time: 2, focus: 1 },
      { time: 4 },
      { time: 6, focus: 1 },
    ],
    0.5,
  );
  assert.deepEqual(points, [
    { time: 0, focus: 0 },
    { time: 2, focus: 0.5 },
    { time: 4, focus: 0.5 },
    { time: 6, focus: 0.75 },
  ]);
  assert.equal(trackFocusAt(points, 1), 0.25);
  assert.equal(trackFocusAt(points, 10), 0.75);
  assert.match(trackExpression(points), /if\(lt\(t,2\)/);
});
test("tracking expressions reject invalid or injected values", () => {
  for (const p of [
    [{ time: 0, focus: "1;evil" }],
    [{ time: 0, focus: 2 }],
    [
      { time: 2, focus: 0.5 },
      { time: 1, focus: 0.1 },
    ],
  ])
    assert.throws(() => trackExpression(p), /Invalid/);
});
