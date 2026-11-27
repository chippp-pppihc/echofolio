import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
export const dataDir = process.env.TINGYE_DATA_DIR
  ? path.resolve(process.env.TINGYE_DATA_DIR)
  : path.join(projectRoot, "data");
export const uploadsDir = path.join(dataDir, "uploads");
export const processedDir = path.join(dataDir, "processed");
export const envFile = process.env.TINGYE_ENV_FILE
  ? path.resolve(process.env.TINGYE_ENV_FILE)
  : path.join(projectRoot, ".env.local");

export const defaultSettings = {
  apiHost: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  visionModel: "qwen-vl-plus",
  textModel: "qwen-plus",
  monthlyBudget: 10,
  defaultVoiceLocale: "en-US",
  defaultRate: 0.9
};

for (const dir of [dataDir, uploadsDir, processedDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

function parseEnv(content) {
  const values = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export function loadSecrets() {
  if (!fs.existsSync(envFile)) return {};
  return parseEnv(fs.readFileSync(envFile, "utf8"));
}

export function saveApiKey(apiKey) {
  const current = loadSecrets();
  current.DASHSCOPE_API_KEY = String(apiKey || "").trim();
  const output = Object.entries(current)
    .map(([key, value]) => `${key}=${String(value).replace(/[\r\n]/g, "")}`)
    .join("\n");
  fs.writeFileSync(envFile, `${output}\n`, "utf8");
}

export function getApiKey() {
  return (
    loadSecrets().DASHSCOPE_API_KEY ||
    process.env.DASHSCOPE_API_KEY ||
    ""
  ).trim();
}
