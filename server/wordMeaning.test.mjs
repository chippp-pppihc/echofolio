import test from "node:test";
import assert from "node:assert/strict";
import {
  getWordMeaning,
  getWordPartOfSpeech
} from "../src/lib/wordMeaning.js";

test("shared word meaning removes part of speech before highlight offsets", () => {
  const word = {
    contextMeaning: "",
    dictionary: {
      definitions: ["n. 假释, 誓言, 释放宣言\nvt. 宣誓后释放, 使假释出狱"]
    }
  };

  assert.equal(
    getWordMeaning(word),
    "假释, 誓言, 释放宣言\nvt. 宣誓后释放, 使假释出狱"
  );
  assert.equal(getWordPartOfSpeech(word.dictionary), "n. · vt.");
  assert.equal(getWordMeaning(word).slice(0, 2), "假释");
});
