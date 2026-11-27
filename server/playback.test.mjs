import test from "node:test";
import assert from "node:assert/strict";
import {
  createTextTimeline,
  playbackPosition,
  playbackProgress,
  resumeSlice
} from "../src/lib/playback.js";

test("full playback timeline preserves and restores a sentence checkpoint", () => {
  const timeline = createTextTimeline([
    { english: "First sentence." },
    { english: "Second sentence is longer." },
    { english: "Third sentence." }
  ]);
  const progress = playbackProgress(timeline, 1, 8);
  const position = playbackPosition(timeline, progress);

  assert.equal(position.sentenceIndex, 1);
  assert.equal(position.charIndex, 8);
});

test("resumeSlice restarts at the beginning of an interrupted word", () => {
  const result = resumeSlice("Listen to this sentence again.", 13);

  assert.equal(result.charIndex, 10);
  assert.equal(result.text, "this sentence again.");
});
