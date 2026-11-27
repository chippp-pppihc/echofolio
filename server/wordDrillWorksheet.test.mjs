import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWordDrillWorksheet,
  splitWorksheetPages
} from "./wordDrillWorksheet.mjs";

test("word drill worksheet keeps thirty words on each full page", async () => {
  const words = Array.from({ length: 101 }, (_, index) => ({
    meaning: `Meaning ${index + 1}`
  }));
  assert.deepEqual(
    splitWorksheetPages(words).map((page) => page.length),
    [30, 30, 30, 11]
  );
  const document = await buildWordDrillWorksheet({
    folderTitle: "Day 01",
    words
  });
  assert.ok(document.length > 5000);
  assert.deepEqual([...document.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
});
