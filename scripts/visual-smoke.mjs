import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";

const projectRoot = path.resolve(import.meta.dirname, "..");
const artifactDir = path.join(projectRoot, "artifacts");
fs.mkdirSync(artifactDir, { recursive: true });
process.env.TINGYE_DATA_DIR = path.join(
  os.tmpdir(),
  `tingye-visual-${randomUUID()}`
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
const address = server.address();
const baseUrl = `http://127.0.0.1:${address.port}`;

async function screenshot(url, name, size = "1440,1100") {
  const output = path.join(artifactDir, name);
  const profile = path.join(
    os.tmpdir(),
    `tingye-edge-${randomUUID()}`
  );
  await new Promise((resolve, reject) => {
    const child = spawn(
      edgePath,
      [
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--no-first-run",
        `--user-data-dir=${profile}`,
        `--window-size=${size}`,
        "--virtual-time-budget=2500",
        `--screenshot=${output}`,
        url
      ],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true }
    );
    let errors = "";
    child.stderr.on("data", (chunk) => {
      errors += chunk.toString();
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0 && fs.existsSync(output)) resolve();
      else reject(new Error(errors || `Edge 退出码：${code}`));
    });
  });
  return output;
}

try {
  const outputs = [];
  outputs.push(
    await screenshot(
      `${baseUrl}/current-study`,
      "current-study-empty.png",
      "1280,900"
    )
  );
  const demoResponse = await fetch(`${baseUrl}/api/demo`, { method: "POST" });
  const demo = await demoResponse.json();
  const secondDemoResponse = await fetch(`${baseUrl}/api/demo`, {
    method: "POST"
  });
  const secondDemo = await secondDemoResponse.json();
  await fetch(`${baseUrl}/api/passages/${demo.id}/title`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Section A · Urban pollinators" })
  });
  await fetch(`${baseUrl}/api/passages/${secondDemo.id}/title`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Section C · Rooftop habitats" })
  });
  for (const [word, sentenceId, highlightColor] of [
    ["evidence", demo.segments[0].sentences[0].id, "yellow"],
    ["essential", demo.segments[1].sentences[0].id, "blue"],
    ["restore", secondDemo.segments[2].sentences[0].id, "peach"],
    ["significant", secondDemo.segments[3].sentences[0].id, "mint"]
  ]) {
    await fetch(`${baseUrl}/api/vocabulary/${word}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state: "learning", sentenceId, highlightColor })
    });
  }
  outputs.push(
    await screenshot(`${baseUrl}/library`, "library-book-page.png", "1440,1050")
  );
  outputs.push(
    await screenshot(
      `${baseUrl}/library`,
      "library-book-page-compact.png",
      "750,900"
    )
  );
  outputs.push(
    await screenshot(
      `${baseUrl}/library`,
      "library-book-page-mobile.png",
      "600,900"
    )
  );
  outputs.push(
    await screenshot(`${baseUrl}/import`, "import-book-page.png", "1440,1050")
  );
  outputs.push(
    await screenshot(
      `${baseUrl}/passage/${demo.id}`,
      "current-study-book-page.png",
      "1440,1050"
    )
  );
  outputs.push(
    await screenshot(
      `${baseUrl}/passage/${demo.id}/review`,
      "review-book-page.png",
      "1440,1050"
    )
  );
  outputs.push(
    await screenshot(
      `${baseUrl}/vocabulary`,
      "vocabulary-book-page.png",
      "1440,1200"
    )
  );
  outputs.push(
    await screenshot(`${baseUrl}/settings`, "settings-page.png", "1280,1000")
  );
  for (const output of outputs) console.log(output);
} finally {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
}
