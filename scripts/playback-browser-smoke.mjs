import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";

const projectRoot = path.resolve(import.meta.dirname, "..");
process.env.TINGYE_DATA_DIR = path.join(
  os.tmpdir(),
  `tingye-playback-${randomUUID()}`
);
process.env.TINGYE_ENV_FILE = path.join(
  process.env.TINGYE_DATA_DIR,
  ".env.local"
);

const edgeCandidates = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
];
const edgePath = edgeCandidates.find(fs.existsSync);
if (!edgePath) throw new Error("没有找到 Microsoft Edge");

const { app } = await import("../server/index.mjs");
const server = await new Promise((resolve) => {
  const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
});
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const demo = await fetch(`${baseUrl}/api/demo`, { method: "POST" }).then(
  (response) => response.json()
);
const debugPort = await availablePort();
const profile = path.join(os.tmpdir(), `tingye-edge-${randomUUID()}`);
const edge = spawn(
  edgePath,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--remote-allow-origins=*",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    "about:blank"
  ],
  { stdio: "ignore", windowsHide: true }
);

let client;
try {
  const target = await waitForTarget(debugPort);
  client = await connectCdp(target.webSocketDebuggerUrl);
  await client.send("Page.enable");
  await client.send("Runtime.enable");
  await client.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      class FakeSpeechSynthesisUtterance {
        constructor(text) {
          this.text = text;
          this.lang = "";
          this.rate = 1;
          this.voice = null;
        }
      }
      const fakeSpeech = {
        current: null,
        paused: false,
        getVoices() { return []; },
        cancel() { this.current = null; this.paused = false; },
        pause() { this.paused = true; },
        resume() { this.paused = false; },
        speak(utterance) {
          this.current = utterance;
          queueMicrotask(() => utterance.onstart?.());
        }
      };
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        configurable: true,
        value: FakeSpeechSynthesisUtterance
      });
      Object.defineProperty(window, "speechSynthesis", {
        configurable: true,
        value: fakeSpeech
      });
    `
  });
  await client.send("Page.navigate", {
    url: `${baseUrl}/passage/${demo.id}`
  });
  await waitFor(
    async () =>
      Boolean(
        await evaluate(
          client,
          `Boolean(document.querySelector(".player-main-button"))`
        )
      ),
    "播放器没有加载"
  );

  await evaluate(client, `document.querySelector(".player-main-button").click()`);
  await waitFor(
    async () =>
      (await evaluate(
        client,
        `document.querySelector(".player-main-button").getAttribute("aria-label")`
      )) === "Pause",
    "全文没有进入播放状态"
  );
  assert.equal(
    await evaluate(
      client,
      `document.querySelector(".record-player").classList.contains("is-spinning") &&
        getComputedStyle(
          document.querySelector(".vinyl-record")
        ).animationName === "vinyl-record-spin"`
    ),
    true,
    "全文播放时磁带没有转动"
  );

  await evaluate(
    client,
    `speechSynthesis.current.onboundary?.({ charIndex: 5, name: "word" })`
  );
  await delay(30);
  const checkpointValue = Number(
    await evaluate(client, `document.querySelector(".player-progress input").value`)
  );
  assert.ok(checkpointValue > 0, "全文进度没有记录单词断点");

  await evaluate(
    client,
    `document.querySelectorAll(".sentence-play")[1].click()`
  );
  await waitFor(
    async () =>
      (await evaluate(
        client,
        `document.querySelector(".player-main-button").getAttribute("aria-label")`
      )) === "Play all",
    "单句播放后全文按钮没有恢复为可播放状态"
  );
  assert.equal(
    await evaluate(
      client,
      `document.querySelector(".record-player").classList.contains("is-spinning")`
    ),
    true,
    "单句播放时磁带没有转动"
  );
  assert.equal(
    Number(
      await evaluate(
        client,
        `document.querySelector(".player-progress input").value`
      )
    ),
    checkpointValue,
    "单句播放改变了全文进度"
  );

  await evaluate(client, `speechSynthesis.current.onend?.()`);
  await delay(30);
  await evaluate(client, `document.querySelector(".player-main-button").click()`);
  await waitFor(
    async () =>
      (await evaluate(client, `speechSynthesis.current?.text || ""`)).startsWith(
        "people assume"
      ),
    "全文没有从中断的单词位置继续"
  );

  await evaluate(
    client,
    `document.querySelectorAll(".sentence-bookmark")[2].click()`
  );
  await waitFor(async () => {
    const current = await fetch(`${baseUrl}/api/current-study`).then(
      (response) => response.json()
    );
    return (
      current?.id === demo.id &&
      current.progress?.bookmarkSentenceId ===
        demo.segments[2].sentences[0].id
    );
  }, "当前学习材料或句子书签没有保存");

  await client.send("Page.navigate", { url: `${baseUrl}/current-study` });
  await waitFor(
    async () =>
      (await evaluate(client, `location.pathname`)) === `/passage/${demo.id}` &&
      (await evaluate(client, `location.search`)) === "?resume=1",
    "当前学习页没有返回上次学习材料"
  );

  await fetch(`${baseUrl}/api/vocabulary/essential`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      state: "learning",
      sentenceId: demo.segments[1].sentences[0].id
    })
  });
  await client.send("Page.navigate", { url: `${baseUrl}/vocabulary` });
  await waitFor(
    async () =>
      Boolean(
        await evaluate(
          client,
          `Boolean(document.querySelector(".vocabulary-folder"))`
        )
      ),
    "生词本分类没有加载"
  );
  await waitFor(
    async () =>
      Boolean(
        await evaluate(
          client,
          `Boolean(document.querySelector(".vocabulary-row"))`
        )
      ),
    "生词分类没有显示单词"
  );
  await evaluate(
    client,
    `{
      const input = document.querySelector(".search-box input");
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      ).set;
      setter.call(input, "essential");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }`
  );
  await waitFor(
    async () =>
      (await evaluate(
        client,
        `document.querySelector(".search-box input").value`
      )) === "essential",
    "生词搜索条件没有更新"
  );
  await client.send("Page.navigate", { url: `${baseUrl}/current-study` });
  await waitFor(
    async () =>
      (await evaluate(client, `location.pathname`)) === `/passage/${demo.id}`,
    "从生词本进入当前学习页失败"
  );
  await waitFor(
    async () =>
      (await evaluate(
        client,
        `document.querySelector(".word-token.is-saved-word")?.textContent || ""`
      )) === "essential",
    "已加入生词本的单词没有在学习页高亮"
  );
  assert.equal(
    await evaluate(
      client,
      `document.querySelector(".word-token.is-saved-word").classList.contains("highlight--yellow")`
    ),
    true,
    "新生词没有使用默认淡黄色"
  );
  const yellowBackground = await evaluate(
    client,
    `getComputedStyle(document.querySelector(".word-token.is-saved-word")).backgroundColor`
  );
  await evaluate(
    client,
    `document.querySelector(".word-token.is-saved-word").click()`
  );
  await waitFor(
    async () =>
      Boolean(
        await evaluate(
          client,
          `Boolean(document.querySelector(".highlight-picker .highlight--blue"))`
        )
      ),
    "学习页没有显示高亮颜色选择器"
  );
  await evaluate(
    client,
    `document.querySelector(".highlight-picker .highlight--blue").click()`
  );
  await waitFor(
    async () =>
      Boolean(
        await evaluate(
          client,
          `document.querySelector(".word-token.is-saved-word").classList.contains("highlight--blue")`
        )
      ),
    "学习页改色后没有立即更新高亮"
  );
  const blueBackground = await evaluate(
    client,
    `getComputedStyle(document.querySelector(".word-token.is-saved-word")).backgroundColor`
  );
  assert.notEqual(
    blueBackground,
    yellowBackground,
    "学习页虽然更新了选中状态，但实际背景色没有改变"
  );
  assert.equal(
    await evaluate(
      client,
      `document.querySelector(".highlight-picker").textContent.trim()`
    ),
    "",
    "学习页颜色选择器仍然显示了多余的文字"
  );
  await client.send("Page.navigate", { url: `${baseUrl}/vocabulary` });
  await waitFor(
    async () =>
      (await evaluate(
        client,
        `document.querySelector(".search-box input")?.value || ""`
      )) === "essential" &&
      Boolean(
        await evaluate(
          client,
          `Boolean(document.querySelector(".vocabulary-list"))`
        )
      ),
    "返回生词本后没有恢复搜索和展开状态"
  );
  assert.equal(
    await evaluate(
      client,
      `document.querySelector(".vocabulary-row").classList.contains("highlight--blue")`
    ),
    true,
    "学习页选择的颜色没有同步到生词本"
  );
  assert.equal(
    await evaluate(
      client,
      `getComputedStyle(document.querySelector(".vocabulary-index--highlight")).backgroundColor`
    ),
    blueBackground,
    "生词本编号栏没有显示与学习页一致的颜色"
  );
  assert.equal(
    await evaluate(
      client,
      `document.querySelector(".vocabulary-index--highlight").tagName`
    ),
    "BUTTON",
    "生词本编号栏不可点击"
  );
  assert.equal(
    await evaluate(
      client,
      `Boolean(document.querySelector(".vocabulary-color-control"))`
    ),
    false,
    "生词本仍然显示了单独的颜色选择框"
  );
  await evaluate(
    client,
    `document.querySelector(".vocabulary-index--highlight").click()`
  );
  await waitFor(async () => {
    const vocabulary = await fetch(`${baseUrl}/api/vocabulary?q=essential`).then(
      (response) => response.json()
    );
    return vocabulary[0]?.highlightColor === "peach";
  }, "生词本改色没有保存");
  await client.send("Page.navigate", { url: `${baseUrl}/current-study` });
  await waitFor(
    async () =>
      Boolean(
        await evaluate(
          client,
          `document.querySelector(".word-token.is-saved-word")?.classList.contains("highlight--peach")`
        )
    ),
    "生词本选择的颜色没有同步回学习页"
  );
  await client.send("Page.navigate", { url: `${baseUrl}/vocabulary` });
  await waitFor(
    async () =>
      Boolean(
        await evaluate(
          client,
          `Boolean(document.querySelector(".icon-button--danger"))`
        )
      ),
    "撤销测试前没有加载生词"
  );
  await evaluate(
    client,
    `document.querySelector(".icon-button--danger").click()`
  );
  await waitFor(
    async () =>
      Boolean(
        await evaluate(
          client,
          `Boolean(document.querySelector(".masthead-undo:not(:disabled)"))`
        )
      ),
    "删除后顶部撤销按钮没有启用"
  );
  assert.equal(
    await evaluate(
      client,
      `Boolean(document.querySelector(".vocabulary-undo"))`
    ),
    false,
    "页面仍然显示旧的撤销提示条"
  );
  assert.equal(
    await evaluate(
      client,
      `Boolean(document.querySelector(".vocabulary-row"))`
    ),
    false,
    "删除后单词仍然显示在生词本"
  );
  await evaluate(
    client,
    `document.querySelector(".masthead-undo").click()`
  );
  await waitFor(
    async () =>
      Boolean(
        await evaluate(
          client,
          `document.querySelector(".vocabulary-row")?.classList.contains("highlight--peach")`
        )
      ),
    "撤销后没有恢复单词及其高亮颜色"
  );
  const restoredVocabulary = await fetch(
    `${baseUrl}/api/vocabulary?q=essential`
  ).then((response) => response.json());
  assert.equal(restoredVocabulary[0]?.state, "learning");
  assert.equal(restoredVocabulary[0]?.highlightColor, "peach");
  assert.equal(
    restoredVocabulary[0]?.source?.passageId,
    demo.id,
    "撤销后没有恢复单词来源分类"
  );

  await fetch(`${baseUrl}/api/vocabulary/administration`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      state: "learning",
      sentenceId: demo.segments[0].sentences[0].id,
      highlightColor: "yellow"
    })
  });
  await evaluate(
    client,
    `{
      const input = document.querySelector(".search-box input");
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      ).set;
      setter.call(input, "administration");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }`
  );
  await waitFor(
    async () =>
      (await evaluate(
        client,
        `document.querySelector(".vocabulary-word h2")?.textContent || ""`
      )) === "administration",
    "长单词测试数据没有加载"
  );
  await evaluate(
    client,
    `document.querySelector(".word-audio")?.scrollIntoView({
      block: "center",
      inline: "nearest"
    })`
  );
  await delay(120);
  const longWordLayout = await evaluate(
    client,
    `(() => {
      const cell = document.querySelector(".vocabulary-word");
      const heading = cell.querySelector("h2");
      const audioButton = cell.querySelector(".word-audio");
      const cellRect = cell.getBoundingClientRect();
      const headingRect = heading.getBoundingClientRect();
      const audioRect = audioButton.getBoundingClientRect();
      const hitTarget = document.elementFromPoint(
        audioRect.left + audioRect.width / 2,
        audioRect.top + audioRect.height / 2
      );
      return {
        headingInside: headingRect.right <= cellRect.right + 0.5,
        audioInside: audioRect.right <= cellRect.right + 0.5,
        audioClickable: hitTarget === audioButton || audioButton.contains(hitTarget)
      };
    })()`
  );
  assert.equal(longWordLayout.headingInside, true, "长单词仍然超出单词栏");
  assert.equal(longWordLayout.audioInside, true, "发音按钮超出单词栏");
  assert.equal(
    longWordLayout.audioClickable,
    true,
    "长单词覆盖了发音按钮的点击区域"
  );
  fs.mkdirSync(path.join(projectRoot, "artifacts"), { recursive: true });
  const longWordScreenshot = await client.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: false
  });
  fs.writeFileSync(
    path.join(projectRoot, "artifacts", "vocabulary-long-word.png"),
    Buffer.from(longWordScreenshot.data, "base64")
  );
  await evaluate(client, `document.querySelector(".word-audio").click()`);
  await waitFor(
    async () =>
      (await evaluate(client, `speechSynthesis.current?.text || ""`)) ===
      "administration",
    "长单词发音按钮没有触发播放"
  );

  await fetch(`${baseUrl}/api/passages/${demo.id}`, { method: "DELETE" });
  await client.send("Page.navigate", { url: `${baseUrl}/current-study` });
  await waitFor(
    async () =>
      (await evaluate(
        client,
        `document.querySelector(".current-study-empty h1")?.textContent || ""`
      )).includes("No current study"),
    "材料删除后没有显示当前学习页空状态"
  );

  console.log("Playback browser flow passed");
} finally {
  client?.close();
  edge.kill();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
}

async function availablePort() {
  const probe = net.createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function waitForTarget(port) {
  let lastError;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(
        (response) => response.json()
      );
      const target = targets.find((item) => item.type === "page");
      if (target) return target;
    } catch (error) {
      lastError = error;
    }
    await delay(50);
  }
  throw lastError || new Error("无法连接浏览器调试端口");
}

async function connectCdp(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });
  return {
    send(method, params = {}) {
      const id = ++nextId;
      socket.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
      });
    },
    close() {
      socket.close();
    }
  };
}

async function evaluate(client, expression) {
  const response = await client.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.text || "浏览器脚本执行失败");
  }
  return response.result.value;
}

async function waitFor(check, message) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (await check()) return;
    await delay(25);
  }
  throw new Error(message);
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
