import express from "express";
import multer from "multer";
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  dataDir,
  getApiKey,
  processedDir,
  projectRoot,
  saveApiKey,
  uploadsDir
} from "./config.mjs";
import {
  addImage,
  advanceWordDrillRound,
  createDemoPassage,
  createManualWordFolder,
  createPassage,
  deleteManualWordFolder,
  deletePassage,
  dictionaryCount,
  getCurrentStudyPassage,
  getPassage,
  getSettings,
  getUsageSummary,
  getWordDrillWorksheetData,
  getWordDrillSession,
  listPassages,
  listManualWords,
  listManualWordFolders,
  listStudyWords,
  listWordDrillFolders,
  lookupWord,
  markPassageReady,
  masterCorrectWordDrillWords,
  renameManualWordFolder,
  renamePassage,
  removeStudyWord,
  removeManualWord,
  restoreStudyWord,
  saveLearningProgress,
  saveManualWord,
  savePassageBookmark,
  saveStudyWord,
  saveWordDrillAnswers,
  setStudyWordColor,
  setStudyWordMeaningHighlight,
  setWordDrillWordState,
  setManualWordColor,
  setManualWordMeaningHighlight,
  setPassageError,
  touchPassage,
  startWordDrillSession,
  submitWordDrillSession,
  updatePassage,
  updateSettings
} from "./db.mjs";
import { analyzeWordContext, recognizePassage } from "./qwen.mjs";
import { buildWordDrillWorksheet } from "./wordDrillWorksheet.mjs";

export const APP_VERSION = "2026.10.15.1";

const app = express();
const port = Number(process.env.PORT || 8787);

app.disable("x-powered-by");
app.use(express.json({ limit: "3mb" }));
app.use("/media", express.static(dataDir, { fallthrough: false }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024,
    files: 6
  },
  fileFilter(_request, file, callback) {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.mimetype)) {
      callback(new Error("仅支持 JPG、PNG、WEBP 图片"));
      return;
    }
    callback(null, true);
  }
});

function asyncRoute(handler) {
  return (request, response, next) =>
    Promise.resolve(handler(request, response, next)).catch(next);
}

function fileExtension(mimeType) {
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/webp") return ".webp";
  return ".jpg";
}

function relativeToData(absolutePath) {
  return path.relative(dataDir, absolutePath);
}

async function persistImage(passageId, file, pageOrder) {
  const id = randomUUID();
  const extension = fileExtension(file.mimetype);
  const passageUploadDir = path.join(uploadsDir, passageId);
  const passageProcessedDir = path.join(processedDir, passageId);
  fs.mkdirSync(passageUploadDir, { recursive: true });
  fs.mkdirSync(passageProcessedDir, { recursive: true });
  const originalPath = path.join(passageUploadDir, `${id}${extension}`);
  const processedPath = path.join(passageProcessedDir, `${id}.jpg`);
  fs.writeFileSync(originalPath, file.buffer);
  const result = await sharp(file.buffer)
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({
      width: 2200,
      height: 3000,
      fit: "inside",
      withoutEnlargement: true
    })
    .modulate({ brightness: 1.03, saturation: 0.82 })
    .sharpen({ sigma: 0.8 })
    .jpeg({ quality: 88, mozjpeg: true })
    .toFile(processedPath);
  const image = {
    id,
    originalPath: relativeToData(originalPath),
    processedPath: relativeToData(processedPath),
    fileName: file.originalname,
    pageOrder,
    width: result.width,
    height: result.height
  };
  addImage(passageId, image);
  return image;
}

app.get("/api/status", (_request, response) => {
  const settings = getSettings();
  response.json({
    appVersion: APP_VERSION,
    configured: Boolean(getApiKey()),
    dictionaryCount: dictionaryCount(),
    settings: {
      ...settings,
      hasApiKey: Boolean(getApiKey())
    },
    usage: getUsageSummary()
  });
});

app.get("/api/passages", (_request, response) => {
  response.json(listPassages());
});

app.get("/api/current-study", (_request, response) => {
  response.json(getCurrentStudyPassage());
});

app.get("/api/passages/:id", (request, response) => {
  const passage = getPassage(request.params.id);
  if (!passage) {
    response.status(404).json({ error: "没有找到这篇材料" });
    return;
  }
  touchPassage(passage.id);
  response.json(passage);
});

app.put("/api/passages/:id/progress", (request, response) => {
  try {
    const passage = saveLearningProgress(
      request.params.id,
      request.body.sentenceId || null
    );
    if (!passage) {
      response.status(404).json({ error: "没有找到这篇材料" });
      return;
    }
    response.json(passage);
  } catch (error) {
    if (error.code === "INVALID_SENTENCE") {
      response.status(400).json({ error: error.message });
      return;
    }
    throw error;
  }
});

app.put("/api/passages/:id/bookmark", (request, response) => {
  try {
    const passage = savePassageBookmark(
      request.params.id,
      request.body.sentenceId || null
    );
    if (!passage) {
      response.status(404).json({ error: "没有找到这篇材料" });
      return;
    }
    response.json(passage);
  } catch (error) {
    if (error.code === "INVALID_SENTENCE") {
      response.status(400).json({ error: error.message });
      return;
    }
    throw error;
  }
});

app.post(
  "/api/passages/import",
  upload.array("images", 6),
  asyncRoute(async (request, response) => {
    if (!request.files?.length) {
      response.status(400).json({ error: "请至少选择一张图片" });
      return;
    }
    const requestedTitle = String(request.body.title || "").trim();
    const passage = createPassage({
      title: requestedTitle || "正在整理的新材料"
    });
    for (const [index, file] of request.files.entries()) {
      await persistImage(passage.id, file, index);
    }
    const withImages = getPassage(passage.id);
    try {
      const content = await recognizePassage(withImages);
      const saved = updatePassage(passage.id, {
        ...content,
        title: requestedTitle || content.title,
        status: "review"
      });
      response.status(201).json(saved);
    } catch (error) {
      setPassageError(passage.id, error.message);
      response.status(error.code === "CONFIG_REQUIRED" ? 400 : 502).json({
        error: error.message,
        code: error.code || "RECOGNITION_FAILED",
        passage: getPassage(passage.id)
      });
    }
  })
);

app.post(
  "/api/passages/:id/retry",
  asyncRoute(async (request, response) => {
    const passage = getPassage(request.params.id);
    if (!passage) {
      response.status(404).json({ error: "没有找到这篇材料" });
      return;
    }
    try {
      const content = await recognizePassage(passage);
      const keepExistingTitle =
        passage.title && passage.title !== "正在整理的新材料";
      response.json(
        updatePassage(passage.id, {
          ...content,
          title: keepExistingTitle ? passage.title : content.title,
          status: "review"
        })
      );
    } catch (error) {
      setPassageError(passage.id, error.message);
      response.status(error.code === "CONFIG_REQUIRED" ? 400 : 502).json({
        error: error.message,
        code: error.code || "RECOGNITION_FAILED",
        passage: getPassage(passage.id)
      });
    }
  })
);

app.put("/api/passages/:id", (request, response) => {
  const updated = updatePassage(request.params.id, request.body);
  if (!updated) {
    response.status(404).json({ error: "没有找到这篇材料" });
    return;
  }
  response.json(updated);
});

app.patch("/api/passages/:id/title", (request, response) => {
  const passage = getPassage(request.params.id);
  if (!passage) {
    response.status(404).json({ error: "没有找到这篇资料" });
    return;
  }
  try {
    response.json(renamePassage(passage.id, request.body.title));
  } catch (error) {
    if (error.code === "INVALID_TITLE") {
      response.status(400).json({ error: error.message });
      return;
    }
    throw error;
  }
});

app.post("/api/passages/:id/complete", (request, response) => {
  const passage = markPassageReady(request.params.id);
  if (!passage) {
    response.status(404).json({ error: "没有找到这篇材料" });
    return;
  }
  response.json(passage);
});

app.delete("/api/passages/:id", (request, response) => {
  const passage = getPassage(request.params.id);
  if (!passage) {
    response.status(404).json({ error: "没有找到这篇材料" });
    return;
  }
  const imagePaths = deletePassage(passage.id);
  for (const image of imagePaths) {
    for (const relativePath of [image.original_path, image.processed_path]) {
      const absolutePath = path.resolve(dataDir, relativePath);
      if (absolutePath.startsWith(path.resolve(dataDir)) && fs.existsSync(absolutePath)) {
        fs.unlinkSync(absolutePath);
      }
    }
  }
  response.status(204).end();
});

app.post("/api/demo", (_request, response) => {
  response.status(201).json(createDemoPassage());
});

app.get("/api/dictionary/:word", (request, response) => {
  const entry = lookupWord(request.params.word);
  response.json({
    ...entry,
    study: entry.headword ? getStudyState(entry.headword) : null
  });
});

function getStudyState(headword) {
  return listStudyWords({ query: headword }).find(
    (item) => item.headword.toLowerCase() === headword.toLowerCase()
  ) || null;
}

app.post(
  "/api/dictionary/context",
  asyncRoute(async (request, response) => {
    const { word, sentence } = request.body;
    if (!word || !sentence) {
      response.status(400).json({ error: "缺少单词或来源句" });
      return;
    }
    const dictionary = lookupWord(word);
    const result = await analyzeWordContext({
      word,
      sentence,
      definitions: dictionary.definitions
    });
    response.json(result);
  })
);

app.get("/api/vocabulary", (request, response) => {
  response.json(
    listStudyWords({
      state: request.query.state || undefined,
      query: request.query.q || undefined
    })
  );
});

app.put("/api/vocabulary/:word", (request, response) => {
  response.json(
    saveStudyWord({
      headword: request.params.word,
      state: request.body.state || "learning",
      contextMeaning: request.body.contextMeaning || "",
      sentenceId: request.body.sentenceId || null,
      highlightColor: request.body.highlightColor
    })
  );
});

app.patch("/api/vocabulary/:word/color", (request, response) => {
  const highlightColor = request.body.highlightColor;
  if (
    !["yellow", "mint", "blue", "peach", "lavender"].includes(
      highlightColor
    )
  ) {
    response.status(400).json({ error: "请选择有效的高亮颜色" });
    return;
  }
  const updated = setStudyWordColor(request.params.word, highlightColor);
  if (!updated) {
    response.status(404).json({ error: "这个单词还没有加入生词本" });
    return;
  }
  response.json(updated);
});

app.patch("/api/vocabulary/:word/meaning-highlight", (request, response) => {
  if (!Array.isArray(request.body.meaningHighlights)) {
    response.status(400).json({ error: "请选择需要高亮的释义文字" });
    return;
  }
  const updated = setStudyWordMeaningHighlight(
    request.params.word,
    request.body.meaningHighlights
  );
  if (!updated) {
    response.status(404).json({ error: "这个单词还没有加入生词本" });
    return;
  }
  response.json(updated);
});

app.post("/api/vocabulary/:word/restore", (request, response) => {
  response.json(
    restoreStudyWord({
      headword: request.params.word,
      state: request.body.state || "learning",
      contextMeaning: request.body.contextMeaning || "",
      sentenceId: request.body.sentenceId || null,
      highlightColor: request.body.highlightColor,
      meaningHighlighted: Boolean(request.body.meaningHighlighted),
      meaningHighlights: request.body.meaningHighlights,
      createdAt: request.body.createdAt,
      updatedAt: request.body.updatedAt
    })
  );
});

app.delete("/api/vocabulary/:word", (request, response) => {
  const removed = removeStudyWord(request.params.word);
  if (!removed) {
    response.status(404).json({ error: "这个单词已经不在生词本中" });
    return;
  }
  response.json(removed);
});

app.get("/api/manual-vocabulary", (request, response) => {
  response.json(
    listManualWords({
      state: request.query.state || undefined,
      query: request.query.q || undefined
    })
  );
});

app.get("/api/manual-vocabulary-folders", (_request, response) => {
  response.json(listManualWordFolders());
});

app.post("/api/manual-vocabulary-folders", (request, response) => {
  const result = createManualWordFolder(request.body.name);
  if (!result) {
    response.status(400).json({ error: "Enter a folder name up to 40 characters" });
    return;
  }
  if (result.duplicate) {
    response.status(409).json({
      error: "This folder already exists",
      folder: result.folder
    });
    return;
  }
  response.status(201).json(result.folder);
});

app.patch("/api/manual-vocabulary-folders/:id", (request, response) => {
  const result = renameManualWordFolder(request.params.id, request.body.name);
  if (result.protected) {
    response.status(403).json({ error: "Inbox cannot be renamed" });
    return;
  }
  if (result.invalid) {
    response.status(400).json({ error: "Enter a folder name up to 40 characters" });
    return;
  }
  if (result.missing) {
    response.status(404).json({ error: "Folder not found" });
    return;
  }
  if (result.duplicate) {
    response.status(409).json({ error: "This folder already exists" });
    return;
  }
  response.json(result.folder);
});

app.delete("/api/manual-vocabulary-folders/:id", (request, response) => {
  const result = deleteManualWordFolder(request.params.id);
  if (result.protected) {
    response.status(403).json({ error: "Inbox cannot be deleted" });
    return;
  }
  if (result.missing) {
    response.status(404).json({ error: "Folder not found" });
    return;
  }
  response.json(result);
});

app.put("/api/manual-vocabulary/:word", (request, response) => {
  const saved = saveManualWord({
    headword: request.params.word,
    note: request.body.note,
    state: request.body.state,
    highlightColor: request.body.highlightColor,
    folderId: request.body.folderId
  });
  if (!saved) {
    response.status(400).json({ error: "Enter a valid English word" });
    return;
  }
  response.json(saved);
});

app.patch("/api/manual-vocabulary/:word/color", (request, response) => {
  const updated = setManualWordColor(
    request.params.word,
    request.body.highlightColor
  );
  if (!updated) {
    response.status(400).json({ error: "Choose a valid color" });
    return;
  }
  response.json(updated);
});

app.patch(
  "/api/manual-vocabulary/:word/meaning-highlight",
  (request, response) => {
    if (!Array.isArray(request.body.meaningHighlights)) {
      response.status(400).json({ error: "Select the meaning text to highlight" });
      return;
    }
    const updated = setManualWordMeaningHighlight(
      request.params.word,
      request.body.meaningHighlights
    );
    if (!updated) {
      response.status(404).json({ error: "Word not found" });
      return;
    }
    response.json(updated);
  }
);

app.delete("/api/manual-vocabulary/:word", (request, response) => {
  const removed = removeManualWord(request.params.word);
  if (!removed) {
    response.status(404).json({ error: "This word is not in My Words" });
    return;
  }
  response.json(removed);
});

app.get("/api/word-drill/folders", (request, response) => {
  response.set("Cache-Control", "no-store");
  response.json(listWordDrillFolders(request.query.collection));
});

app.get("/api/word-drill/session", (_request, response) => {
  response.json(getWordDrillSession());
});

app.get(
  "/api/word-drill/session/worksheet",
  asyncRoute(async (_request, response) => {
    const worksheet = getWordDrillWorksheetData();
    if (!worksheet) {
      response.status(404).json({ error: "No active word drill" });
      return;
    }
    if (!worksheet.words.length) {
      response.status(400).json({
        error: "This folder has no Learning words to export"
      });
      return;
    }
    const buffer = await buildWordDrillWorksheet(worksheet);
    const fileName = `${worksheet.folderTitle} Word Drill.docx`;
    response.set({
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="EchoFolio-Word-Drill.docx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Content-Length": String(buffer.length),
      "X-Worksheet-Word-Count": String(worksheet.words.length),
      "Cache-Control": "no-store"
    });
    response.send(buffer);
  })
);

app.post("/api/word-drill/session", (request, response) => {
  const result = startWordDrillSession({
    collection: request.body.collection,
    folderId: request.body.folderId,
    colorFilter: request.body.colorFilter
  });
  if (result.missing) {
    response.status(404).json({ error: "Folder not found" });
    return;
  }
  if (result.empty) {
    response.status(400).json({
      error:
        request.body.colorFilter && request.body.colorFilter !== "all"
          ? "This folder has no Learning words in this color"
          : "This folder has no Learning words"
    });
    return;
  }
  response.status(201).json(result.session);
});

app.patch("/api/word-drill/session", (request, response) => {
  const session = saveWordDrillAnswers(
    request.body.answers,
    request.body.corrections,
    request.body.elapsedSeconds
  );
  if (!session) {
    response.status(404).json({ error: "No active word drill" });
    return;
  }
  response.json(session);
});

app.post("/api/word-drill/session/submit", (request, response) => {
  const session = submitWordDrillSession();
  if (!session) {
    response.status(404).json({ error: "No active word drill" });
    return;
  }
  response.json(session);
});

app.post("/api/word-drill/session/next-round", (_request, response) => {
  const session = advanceWordDrillRound();
  if (!session) {
    response.status(404).json({ error: "No active word drill" });
    return;
  }
  response.json(session);
});

app.post("/api/word-drill/session/master-correct", (_request, response) => {
  const session = masterCorrectWordDrillWords();
  if (!session) {
    response.status(404).json({ error: "No active word drill" });
    return;
  }
  response.json(session);
});

app.patch("/api/word-drill/session/words/:word", (request, response) => {
  const session = setWordDrillWordState(
    request.params.word,
    request.body.state
  );
  if (!session) {
    response.status(400).json({ error: "Choose Learning or Learned" });
    return;
  }
  response.json(session);
});

app.get("/api/settings", (_request, response) => {
  response.json({
    ...getSettings(),
    hasApiKey: Boolean(getApiKey())
  });
});

app.put("/api/settings", (request, response) => {
  if (request.body.apiKey) saveApiKey(request.body.apiKey);
  if (request.body.clearApiKey) saveApiKey("");
  const settings = updateSettings(request.body);
  response.json({
    ...settings,
    hasApiKey: Boolean(getApiKey())
  });
});

app.get("/api/usage", (_request, response) => {
  response.json(getUsageSummary());
});

const distDir = path.join(projectRoot, "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get("/{*splat}", (_request, response) => {
    response.sendFile(path.join(distDir, "index.html"));
  });
}

app.use((error, _request, response, _next) => {
  console.error(error);
  const status =
    error instanceof multer.MulterError || /仅支持/.test(error.message)
      ? 400
      : 500;
  response.status(status).json({
    error:
      status === 500 ? "程序处理失败，请稍后重试" : error.message
  });
});

export function startServer(listenPort = port) {
  const server = app.listen(listenPort, "127.0.0.1", () => {
    const address = serverAddress(server);
    console.log(`EchoFolio 已启动：http://127.0.0.1:${address}`);
  });
  return server;
}

function serverAddress(server) {
  const address = server?.address?.();
  return typeof address === "object" && address ? address.port : port;
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const server = app.listen(port, "127.0.0.1", () => {
    console.log(`EchoFolio 已启动：http://127.0.0.1:${port}`);
  });
}

export { app };
