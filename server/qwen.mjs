import fs from "node:fs";
import path from "node:path";
import { dataDir, getApiKey } from "./config.mjs";
import {
  getContextCache,
  getSettings,
  getUsageSummary,
  recordUsage,
  setContextCache
} from "./db.mjs";

const extractionPrompt = `
你正在整理大学英语六级听力材料的纸质照片。请严格完成以下任务：
1. 只提取照片中的印刷体英语，忽略所有手写中文、手写英文、箭头、圈画、下划线旁注和批改符号。
2. 保留标题、编号、原有说话人标记、标点、大小写和阅读顺序。
3. 原文有说话人标记时保留；没有时按普通英语语段处理，不得自行虚构角色。
4. 将跨行但属于同一句的印刷文字合并。不要补写图片中不存在的内容。
5. Replace unclear words with [CHECK] and set uncertain to true for that sentence.
6. 为每个英语句子提供自然、准确、简洁的中文翻译。
7. 仅输出合法 JSON，不要 Markdown 代码块或额外说明。
8. 提取当前图片从上到下的全部印刷体英语，包括不同话题、后续段落、题目和选项，不得只处理第一个语段。
9. 图片边缘的残句也必须保留，只输出可见文字，不得推测或补齐图片之外的内容。

JSON 结构：
{
  "title": "材料标题；没有标题时根据正文给出简短中文标题",
  "sourceType": "dialogue 或 prose 或 mixed",
  "segments": [
    {
      "type": "speaker 或 paragraph",
      "speaker": "原文角色；没有则为 null",
      "text": "当前图片中该段可见的全部英文",
      "sentences": [
        {
          "english": "完整英文句子",
          "chinese": "中文翻译",
          "uncertain": false
        }
      ]
    }
  ]
}`.trim();

export function parseModelJson(content) {
  const text = String(content || "").trim();
  const withoutFence = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = withoutFence.indexOf("{");
  const end = withoutFence.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("模型没有返回可读取的 JSON");
  }
  const parsed = JSON.parse(withoutFence.slice(start, end + 1));
  if (!Array.isArray(parsed.segments) || parsed.segments.length === 0) {
    throw new Error("模型返回结果中没有英语语段");
  }
  return {
    title: String(parsed.title || "未命名材料").trim(),
    sourceType: ["dialogue", "prose", "mixed"].includes(parsed.sourceType)
      ? parsed.sourceType
      : "prose",
    segments: parsed.segments
      .map((segment) => {
        const textValue = String(segment.text || "").trim();
        const sentences = Array.isArray(segment.sentences)
          ? segment.sentences
              .map((sentence) => ({
                english: String(sentence.english || "").trim(),
                chinese: String(sentence.chinese || "").trim(),
                uncertain: Boolean(sentence.uncertain)
              }))
              .filter((sentence) => sentence.english)
          : [];
        return {
          type: segment.speaker ? "speaker" : segment.type || "paragraph",
          speaker: segment.speaker ? String(segment.speaker).trim() : null,
          text:
            textValue ||
            sentences.map((sentence) => sentence.english).join(" "),
          sentences
        };
      })
      .filter((segment) => segment.text)
  };
}

function endpoint(apiHost) {
  return `${String(apiHost).replace(/\/+$/, "")}/chat/completions`;
}

async function callChat({ model, messages, passageId, purpose }) {
  const apiKey = getApiKey();
  if (!apiKey) {
    const error = new Error("尚未配置百炼 API Key");
    error.code = "CONFIG_REQUIRED";
    throw error;
  }
  const settings = getSettings();
  const usage = getUsageSummary();
  if (
    Number(settings.monthlyBudget) > 0 &&
    usage.estimatedCny >= Number(settings.monthlyBudget)
  ) {
    const error = new Error(
      `本月预估费用已达到 ¥${Number(settings.monthlyBudget).toFixed(0)} 软预算，请在设置中提高预算后继续`
    );
    error.code = "BUDGET_REACHED";
    throw error;
  }
  const response = await fetch(endpoint(settings.apiHost), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.1,
      ...(/^qwen3\.\d+-(?:plus|flash|max)(?:-|$)/i.test(model)
        ? { enable_thinking: false }
        : {})
    }),
    signal: AbortSignal.timeout(
      purpose === "passage_extraction" ? 600_000 : 120_000
    )
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      body?.error?.message ||
      body?.message ||
      `百炼接口返回 ${response.status}`;
    throw new Error(message);
  }
  const content = body?.choices?.[0]?.message?.content;
  if (!content) throw new Error("百炼接口没有返回内容");
  const promptTokens = Number(body?.usage?.prompt_tokens || 0);
  const completionTokens = Number(body?.usage?.completion_tokens || 0);
  const estimatedCny =
    (promptTokens * 0.8 + completionTokens * 2) / 1_000_000;
  recordUsage({
    passageId,
    purpose,
    model,
    promptTokens,
    completionTokens,
    estimatedCny
  });
  if (body?.choices?.[0]?.finish_reason === "length") {
    throw new Error("模型输出达到长度上限，结果不完整，请拆分该图片后重试");
  }
  return content;
}

function toDataUrl(relativePath) {
  const absolutePath = path.join(dataDir, relativePath);
  const extension = path.extname(absolutePath).toLowerCase();
  const mime =
    extension === ".png"
      ? "image/png"
      : extension === ".webp"
        ? "image/webp"
        : "image/jpeg";
  const base64 = fs.readFileSync(absolutePath).toString("base64");
  return `data:${mime};base64,${base64}`;
}

export async function recognizePassage(passage) {
  const settings = getSettings();
  if (!passage.images?.length) throw new Error("这篇材料没有可识别的图片");
  const pages = [];
  for (const [index, image] of passage.images.entries()) {
    const relativePath = image.processedUrl.replace(/^\/media\//, "");
    try {
      const response = await callChat({
        model: settings.visionModel,
        passageId: passage.id,
        purpose: "passage_extraction",
        messages: [
          {
            role: "system",
            content:
              "你是严谨的英语教材数字化编辑。不得根据常识补写原文，不得把手写批注混入印刷正文。"
          },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `${extractionPrompt}\n当前是第 ${index + 1}/${passage.images.length} 张图片。请完整提取这张图片中的所有可见英语。`
              },
              {
                type: "image_url",
                image_url: { url: toDataUrl(relativePath) },
                min_pixels: 65536,
                max_pixels: 1600000
              }
            ]
          }
        ]
      });
      const page = parseModelJson(response);
      if (!page.segments.length) throw new Error("模型返回结果中没有英语语段");
      pages.push(page);
    } catch (cause) {
      const error = new Error(`第 ${index + 1} 张图片识别失败：${cause.message}`, { cause });
      error.code = cause.code || "RECOGNITION_FAILED";
      throw error;
    }
  }
  return {
    title: pages[0].title,
    sourceType: pages.every((page) => page.sourceType === pages[0].sourceType)
      ? pages[0].sourceType
      : "mixed",
    segments: pages.flatMap((page) => page.segments)
  };
}

export async function analyzeWordContext({ word, sentence, definitions }) {
  const cached = getContextCache(word, sentence);
  if (cached) return { ...cached, cached: true };
  const settings = getSettings();
  const prompt = `
请分析六级听力句子中的单词，只返回合法 JSON。
单词：${word}
句子：${sentence}
本地词典释义：${(definitions || []).join("；") || "无"}

返回：
{
  "contextMeaning": "当前语境中最准确、简短的中文含义",
  "partOfSpeech": "当前词性",
  "cet6Note": "若有六级常考辨析，给出一句简短说明；没有则为空字符串",
  "phrase": "句中值得记忆的固定搭配；没有则为空字符串"
}`.trim();
  const content = await callChat({
    model: settings.textModel,
    passageId: null,
    purpose: "word_context",
    messages: [
      {
        role: "system",
        content:
          "你是大学英语六级词汇老师。解释必须结合当前句子，不罗列无关义项。"
      },
      { role: "user", content: prompt }
    ]
  });
  const result = parseLooseJson(content);
  const normalized = {
    contextMeaning: String(result.contextMeaning || "").trim(),
    partOfSpeech: String(result.partOfSpeech || "").trim(),
    cet6Note: String(result.cet6Note || "").trim(),
    phrase: String(result.phrase || "").trim(),
    cached: false
  };
  setContextCache(word, sentence, normalized);
  return normalized;
}

function parseLooseJson(content) {
  const text = String(content || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("语境分析结果格式错误");
  return JSON.parse(text.slice(start, end + 1));
}
