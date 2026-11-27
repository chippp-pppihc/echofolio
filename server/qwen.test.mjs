import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tingye-qwen-test-"));
process.env.TINGYE_DATA_DIR = testDataDir;
process.env.TINGYE_ENV_FILE = path.join(testDataDir, ".env.local");
const { parseModelJson, recognizePassage } = await import("./qwen.mjs");
const { saveApiKey } = await import("./config.mjs");
const { db, createPassage, updateSettings } = await import("./db.mjs");
saveApiKey("test-key");
updateSettings({ apiHost: "https://example.invalid/v1", visionModel: "qwen3.7-plus" });
after(() => {
  db.close();
  fs.rmSync(testDataDir, { recursive: true, force: true });
});

function imagePassage(count) {
  return {
    id: createPassage({ title: "Multi-page test" }).id,
    images: Array.from({ length: count }, (_, index) => {
      const name = `page-${index + 1}.jpg`;
      fs.writeFileSync(path.join(testDataDir, name), `page-${index + 1}`);
      return { processedUrl: `/media/${name}` };
    })
  };
}

function modelReply(text, options = {}) {
  return new Response(JSON.stringify({
    choices: [{
      finish_reason: options.finishReason || "stop",
      message: { content: JSON.stringify({
        title: "Extracted title",
        sourceType: options.sourceType || "prose",
        segments: options.empty ? [] : [{
          text,
          sentences: [{ english: text, chinese: "测试译文", uncertain: false }]
        }]
      }) }
    }],
    usage: { prompt_tokens: 1, completion_tokens: 1 }
  }), { headers: { "content-type": "application/json" } });
}

test("parseModelJson strips markdown fences and normalizes content", () => {
  const result = parseModelJson(`
\`\`\`json
{
  "title": "Test",
  "sourceType": "dialogue",
  "segments": [
    {
      "speaker": "A",
      "text": "Hello there.",
      "sentences": [
        {"english": "Hello there.", "chinese": "你好。", "uncertain": false}
      ]
    }
  ]
}
\`\`\`
  `);
  assert.equal(result.title, "Test");
  assert.equal(result.sourceType, "dialogue");
  assert.equal(result.segments[0].speaker, "A");
  assert.equal(result.segments[0].sentences[0].chinese, "你好。");
});

test("parseModelJson rejects empty segments", () => {
  assert.throws(
    () => parseModelJson('{"title":"Empty","segments":[]}'),
    /没有英语语段/
  );
});

test("multi-image extraction includes every image once in upload order", async (t) => {
  const requestedPages = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const payload = JSON.parse(options.body);
    const images = payload.messages.flatMap((message) =>
      Array.isArray(message.content)
        ? message.content.filter((part) => part.type === "image_url")
        : []
    );
    assert.equal(images.length, 1);
    const page = Buffer.from(images[0].image_url.url.split(",")[1], "base64").toString();
    requestedPages.push(page);
    return modelReply(`Content from ${page}.`, {
      sourceType: page === "page-2" ? "dialogue" : "prose"
    });
  });
  const result = await recognizePassage(imagePassage(3));
  assert.deepEqual(requestedPages, ["page-1", "page-2", "page-3"]);
  assert.deepEqual(result.segments.map((segment) => segment.text), [
    "Content from page-1.", "Content from page-2.", "Content from page-3."
  ]);
  assert.equal(result.sourceType, "mixed");
});

test("an empty second image fails the whole extraction with its page number", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => modelReply("First page.", {
    empty: ++calls === 2
  }));
  await assert.rejects(recognizePassage(imagePassage(3)), /第 2 张图片识别失败.*没有英语语段/);
  assert.equal(calls, 2);
});

test("truncated model output is rejected even when its JSON parses", async (t) => {
  t.mock.method(globalThis, "fetch", async () => modelReply("Only a partial page.", {
    finishReason: "length"
  }));
  await assert.rejects(recognizePassage(imagePassage(1)), /第 1 张图片识别失败.*结果不完整/);
});
