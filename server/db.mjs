import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { dataDir, defaultSettings } from "./config.mjs";

const databasePath = path.join(dataDir, "tingye.db");
export const db = new DatabaseSync(databasePath);
db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");

db.exec(`
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS learning_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS passages (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'processing',
    source_type TEXT NOT NULL DEFAULT 'prose',
    raw_text TEXT NOT NULL DEFAULT '',
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_studied_at TEXT
  );

  CREATE TABLE IF NOT EXISTS images (
    id TEXT PRIMARY KEY,
    passage_id TEXT NOT NULL REFERENCES passages(id) ON DELETE CASCADE,
    original_path TEXT NOT NULL,
    processed_path TEXT NOT NULL,
    file_name TEXT NOT NULL,
    page_order INTEGER NOT NULL,
    width INTEGER,
    height INTEGER
  );

  CREATE TABLE IF NOT EXISTS segments (
    id TEXT PRIMARY KEY,
    passage_id TEXT NOT NULL REFERENCES passages(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'paragraph',
    speaker TEXT,
    english_text TEXT NOT NULL,
    order_index INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sentences (
    id TEXT PRIMARY KEY,
    segment_id TEXT NOT NULL REFERENCES segments(id) ON DELETE CASCADE,
    english_text TEXT NOT NULL,
    chinese_text TEXT NOT NULL DEFAULT '',
    translation_status TEXT NOT NULL DEFAULT 'ready',
    uncertain INTEGER NOT NULL DEFAULT 0,
    order_index INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS dictionary (
    word TEXT PRIMARY KEY COLLATE NOCASE,
    phonetic TEXT,
    definition TEXT,
    translation TEXT,
    pos TEXT,
    collins INTEGER,
    oxford INTEGER,
    tag TEXT,
    bnc INTEGER,
    frq INTEGER,
    exchange TEXT
  );

  CREATE TABLE IF NOT EXISTS study_words (
    headword TEXT PRIMARY KEY COLLATE NOCASE,
    state TEXT NOT NULL DEFAULT 'learning',
    context_meaning TEXT NOT NULL DEFAULT '',
    source_sentence_id TEXT,
    meaning_highlighted INTEGER NOT NULL DEFAULT 0,
    meaning_highlights_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS manual_word_folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS manual_words (
    headword TEXT PRIMARY KEY COLLATE NOCASE,
    note TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT 'learning',
    highlight_color TEXT NOT NULL DEFAULT 'yellow',
    meaning_highlighted INTEGER NOT NULL DEFAULT 0,
    meaning_highlights_json TEXT NOT NULL DEFAULT '[]',
    folder_id TEXT REFERENCES manual_word_folders(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS word_drill_sessions (
    id TEXT PRIMARY KEY,
    collection TEXT NOT NULL,
    folder_id TEXT NOT NULL,
    folder_title TEXT NOT NULL,
    color_filter TEXT NOT NULL DEFAULT 'all',
    round_number INTEGER NOT NULL DEFAULT 1,
    initial_total INTEGER NOT NULL DEFAULT 0,
    words_json TEXT NOT NULL DEFAULT '[]',
    answers_json TEXT NOT NULL DEFAULT '{}',
    corrections_json TEXT NOT NULL DEFAULT '{}',
    results_json TEXT NOT NULL DEFAULT '[]',
    elapsed_seconds INTEGER NOT NULL DEFAULT 0,
    phase TEXT NOT NULL DEFAULT 'input',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS word_context_cache (
    word TEXT NOT NULL COLLATE NOCASE,
    sentence TEXT NOT NULL,
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (word, sentence)
  );

  CREATE TABLE IF NOT EXISTS usage_records (
    id TEXT PRIMARY KEY,
    passage_id TEXT,
    purpose TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    estimated_cny REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_passages_updated ON passages(updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_images_passage ON images(passage_id, page_order);
  CREATE INDEX IF NOT EXISTS idx_segments_passage ON segments(passage_id, order_index);
  CREATE INDEX IF NOT EXISTS idx_sentences_segment ON sentences(segment_id, order_index);
  CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_records(created_at);
`);

const passageColumns = new Set(
  db.prepare("PRAGMA table_info(passages)").all().map((column) => column.name)
);
if (!passageColumns.has("last_sentence_id")) {
  db.exec("ALTER TABLE passages ADD COLUMN last_sentence_id TEXT");
}
if (!passageColumns.has("bookmark_sentence_id")) {
  db.exec("ALTER TABLE passages ADD COLUMN bookmark_sentence_id TEXT");
}

const studyWordColumns = new Set(
  db.prepare("PRAGMA table_info(study_words)").all().map((column) => column.name)
);
if (!studyWordColumns.has("highlight_color")) {
  db.exec(
    "ALTER TABLE study_words ADD COLUMN highlight_color TEXT NOT NULL DEFAULT 'yellow'"
  );
}
if (!studyWordColumns.has("meaning_highlighted")) {
  db.exec(
    "ALTER TABLE study_words ADD COLUMN meaning_highlighted INTEGER NOT NULL DEFAULT 0"
  );
}
if (!studyWordColumns.has("meaning_highlights_json")) {
  db.exec(
    "ALTER TABLE study_words ADD COLUMN meaning_highlights_json TEXT NOT NULL DEFAULT '[]'"
  );
}

const manualWordColumns = new Set(
  db.prepare("PRAGMA table_info(manual_words)").all().map((column) => column.name)
);
if (!manualWordColumns.has("folder_id")) {
  db.exec("ALTER TABLE manual_words ADD COLUMN folder_id TEXT");
}
if (!manualWordColumns.has("meaning_highlighted")) {
  db.exec(
    "ALTER TABLE manual_words ADD COLUMN meaning_highlighted INTEGER NOT NULL DEFAULT 0"
  );
}
if (!manualWordColumns.has("meaning_highlights_json")) {
  db.exec(
    "ALTER TABLE manual_words ADD COLUMN meaning_highlights_json TEXT NOT NULL DEFAULT '[]'"
  );
}

const wordDrillColumns = new Set(
  db.prepare("PRAGMA table_info(word_drill_sessions)").all().map((column) => column.name)
);
if (!wordDrillColumns.has("corrections_json")) {
  db.exec(
    "ALTER TABLE word_drill_sessions ADD COLUMN corrections_json TEXT NOT NULL DEFAULT '{}'"
  );
}
if (!wordDrillColumns.has("elapsed_seconds")) {
  db.exec(
    "ALTER TABLE word_drill_sessions ADD COLUMN elapsed_seconds INTEGER NOT NULL DEFAULT 0"
  );
}
if (!wordDrillColumns.has("color_filter")) {
  db.exec(
    "ALTER TABLE word_drill_sessions ADD COLUMN color_filter TEXT NOT NULL DEFAULT 'all'"
  );
}

const defaultManualFolderId = "inbox";
const manualFolderTimestamp = new Date().toISOString();
db.prepare(`
  INSERT OR IGNORE INTO manual_word_folders (
    id, name, created_at, updated_at
  ) VALUES (?, ?, ?, ?)
`).run(
  defaultManualFolderId,
  "Inbox",
  manualFolderTimestamp,
  manualFolderTimestamp
);
db.prepare(`
  UPDATE manual_words
  SET folder_id = ?
  WHERE folder_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM manual_word_folders f WHERE f.id = manual_words.folder_id
     )
`).run(defaultManualFolderId);

const now = () => new Date().toISOString();
const highlightColors = new Set([
  "yellow",
  "mint",
  "blue",
  "peach",
  "lavender"
]);

function normalizeMeaningHighlights(value) {
  let source = value;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = [];
    }
  }
  if (!Array.isArray(source)) return [];
  const ranges = source
    .map((range) => ({
      start: Math.max(0, Math.min(100000, Number(range?.start))),
      end: Math.max(0, Math.min(100000, Number(range?.end)))
    }))
    .filter(
      (range) =>
        Number.isFinite(range.start) &&
        Number.isFinite(range.end) &&
        range.end > range.start
    )
    .sort((left, right) => left.start - right.start || left.end - right.end);
  return ranges.reduce((merged, range) => {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      merged.push({ ...range });
    }
    return merged;
  }, []);
}

function transaction(callback) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = callback();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function parseSetting(value, fallback) {
  if (value === undefined) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function getSettings() {
  const rows = db.prepare("SELECT key, value FROM app_settings").all();
  const stored = Object.fromEntries(
    rows.map((row) => [row.key, parseSetting(row.value, row.value)])
  );
  return { ...defaultSettings, ...stored };
}

export function updateSettings(values) {
  const allowed = [
    "apiHost",
    "visionModel",
    "textModel",
    "monthlyBudget",
    "defaultVoiceLocale",
    "defaultRate"
  ];
  const statement = db.prepare(`
    INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  transaction(() => {
    for (const key of allowed) {
      if (values[key] !== undefined) {
        statement.run(key, JSON.stringify(values[key]));
      }
    }
  });
  return getSettings();
}

export function createPassage({ title = "未命名材料", status = "processing" } = {}) {
  const id = randomUUID();
  const timestamp = now();
  db.prepare(`
    INSERT INTO passages (id, title, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, title.trim() || "未命名材料", status, timestamp, timestamp);
  return getPassage(id);
}

export function addImage(passageId, image) {
  db.prepare(`
    INSERT INTO images (
      id, passage_id, original_path, processed_path, file_name,
      page_order, width, height
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    image.id,
    passageId,
    image.originalPath,
    image.processedPath,
    image.fileName,
    image.pageOrder,
    image.width || null,
    image.height || null
  );
}

export function setPassageError(id, message) {
  db.prepare(`
    UPDATE passages SET status = 'failed', error_message = ?, updated_at = ?
    WHERE id = ?
  `).run(String(message).slice(0, 600), now(), id);
}

function sentenceSplitFallback(text) {
  return String(text)
    .split(/(?<=[.!?]["']?)\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function replacePassageContent(passageId, content, status = "review") {
  const title = String(content.title || "未命名材料").trim();
  const sourceType = ["dialogue", "prose", "mixed"].includes(content.sourceType)
    ? content.sourceType
    : "prose";
  const segments = Array.isArray(content.segments) ? content.segments : [];
  const rawText = segments
    .map((segment) =>
      segment.speaker
        ? `${segment.speaker}: ${segment.text || ""}`
        : segment.text || ""
    )
    .join("\n\n");

  transaction(() => {
    const oldSegments = db
      .prepare("SELECT id FROM segments WHERE passage_id = ?")
      .all(passageId);
    const deleteSentences = db.prepare(
      "DELETE FROM sentences WHERE segment_id = ?"
    );
    for (const segment of oldSegments) deleteSentences.run(segment.id);
    db.prepare("DELETE FROM segments WHERE passage_id = ?").run(passageId);

    const insertSegment = db.prepare(`
      INSERT INTO segments (
        id, passage_id, type, speaker, english_text, order_index
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertSentence = db.prepare(`
      INSERT INTO sentences (
        id, segment_id, english_text, chinese_text,
        translation_status, uncertain, order_index
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    segments.forEach((segment, segmentIndex) => {
      const segmentId = segment.id || randomUUID();
      const text = String(segment.text || segment.englishText || "").trim();
      insertSegment.run(
        segmentId,
        passageId,
        segment.type || (segment.speaker ? "speaker" : "paragraph"),
        segment.speaker || null,
        text,
        segmentIndex
      );
      const sentences =
        Array.isArray(segment.sentences) && segment.sentences.length
          ? segment.sentences
          : sentenceSplitFallback(text).map((english) => ({ english }));
      sentences.forEach((sentence, sentenceIndex) => {
        insertSentence.run(
          sentence.id || randomUUID(),
          segmentId,
          String(sentence.english || sentence.englishText || "").trim(),
          String(sentence.chinese || sentence.chineseText || "").trim(),
          sentence.translationStatus || "ready",
          sentence.uncertain ? 1 : 0,
          sentenceIndex
        );
      });
    });

    db.prepare(`
      UPDATE passages
      SET title = ?, status = ?, source_type = ?, raw_text = ?,
          error_message = NULL, updated_at = ?
      WHERE id = ?
    `).run(title, status, sourceType, rawText, now(), passageId);
  });
  return getPassage(passageId);
}

export function updatePassage(id, payload) {
  const existing = getPassage(id);
  if (!existing) return null;
  return replacePassageContent(
    id,
    {
      title: payload.title ?? existing.title,
      sourceType: payload.sourceType ?? existing.sourceType,
      segments: payload.segments ?? existing.segments
    },
    payload.status || existing.status
  );
}

export function renamePassage(id, title) {
  const normalizedTitle = String(title || "").trim();
  if (!normalizedTitle) {
    const error = new Error("资料标题不能为空");
    error.code = "INVALID_TITLE";
    throw error;
  }
  db.prepare(`
    UPDATE passages SET title = ?, updated_at = ?
    WHERE id = ?
  `).run(normalizedTitle.slice(0, 120), now(), id);
  return getPassage(id);
}

export function markPassageReady(id) {
  db.prepare(`
    UPDATE passages SET status = 'ready', updated_at = ?, last_studied_at = ?
    WHERE id = ?
  `).run(now(), now(), id);
  return getPassage(id);
}

export function touchPassage(id) {
  db.prepare(
    "UPDATE passages SET last_studied_at = ?, updated_at = updated_at WHERE id = ?"
  ).run(now(), id);
}

function sentenceBelongsToPassage(passageId, sentenceId) {
  if (!sentenceId) return false;
  return Boolean(
    db.prepare(`
      SELECT 1
      FROM sentences se
      JOIN segments sg ON sg.id = se.segment_id
      WHERE se.id = ? AND sg.passage_id = ?
    `).get(sentenceId, passageId)
  );
}

export function saveLearningProgress(id, sentenceId) {
  if (!db.prepare("SELECT 1 FROM passages WHERE id = ?").get(id)) return null;
  if (sentenceId && !sentenceBelongsToPassage(id, sentenceId)) {
    const error = new Error("学习位置不属于当前材料");
    error.code = "INVALID_SENTENCE";
    throw error;
  }
  const timestamp = now();
  transaction(() => {
    if (sentenceId) {
      db.prepare(`
        UPDATE passages
        SET last_sentence_id = ?, last_studied_at = ?
        WHERE id = ?
      `).run(sentenceId, timestamp, id);
    } else {
      db.prepare(`
        UPDATE passages SET last_studied_at = ? WHERE id = ?
      `).run(timestamp, id);
    }
    db.prepare(`
      INSERT INTO learning_state (key, value)
      VALUES ('current_passage_id', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(id);
  });
  return getPassage(id);
}

export function savePassageBookmark(id, sentenceId = null) {
  if (!db.prepare("SELECT 1 FROM passages WHERE id = ?").get(id)) return null;
  if (sentenceId && !sentenceBelongsToPassage(id, sentenceId)) {
    const error = new Error("书签位置不属于当前材料");
    error.code = "INVALID_SENTENCE";
    throw error;
  }
  db.prepare(`
    UPDATE passages SET bookmark_sentence_id = ? WHERE id = ?
  `).run(sentenceId || null, id);
  return getPassage(id);
}

export function getCurrentStudyPassage() {
  const row = db
    .prepare("SELECT value FROM learning_state WHERE key = 'current_passage_id'")
    .get();
  return row?.value ? getPassage(row.value) : null;
}

export function getPassage(id) {
  const passage = db.prepare("SELECT * FROM passages WHERE id = ?").get(id);
  if (!passage) return null;
  const images = db
    .prepare(
      "SELECT * FROM images WHERE passage_id = ? ORDER BY page_order ASC"
    )
    .all(id)
    .map(mapImage);
  const segmentRows = db
    .prepare(
      "SELECT * FROM segments WHERE passage_id = ? ORDER BY order_index ASC"
    )
    .all(id);
  const sentenceQuery = db.prepare(
    "SELECT * FROM sentences WHERE segment_id = ? ORDER BY order_index ASC"
  );
  const segments = segmentRows.map((segment) => ({
    id: segment.id,
    type: segment.type,
    speaker: segment.speaker,
    text: segment.english_text,
    order: segment.order_index,
    sentences: sentenceQuery.all(segment.id).map(mapSentence)
  }));
  return mapPassage(passage, images, segments);
}

export function listPassages() {
  const rows = db
    .prepare(`
      SELECT p.*,
        (SELECT COUNT(*) FROM images i WHERE i.passage_id = p.id) AS image_count,
        (SELECT COUNT(*) FROM segments s WHERE s.passage_id = p.id) AS segment_count,
        (
          SELECT COUNT(*) FROM sentences se
          JOIN segments sg ON sg.id = se.segment_id
          WHERE sg.passage_id = p.id
        ) AS sentence_count
      FROM passages p
      ORDER BY COALESCE(p.last_studied_at, p.updated_at) DESC
    `)
    .all();
  return rows.map((row) => ({
    ...mapPassage(row, [], []),
    imageCount: row.image_count,
    segmentCount: row.segment_count,
    sentenceCount: row.sentence_count,
    wordCount: String(row.raw_text || "")
      .split(/\s+/)
      .filter(Boolean).length
  }));
}

export function deletePassage(id) {
  return transaction(() => {
    const images = db
      .prepare(
        "SELECT original_path, processed_path FROM images WHERE passage_id = ?"
      )
      .all(id);
    db.prepare(`
      DELETE FROM study_words
      WHERE source_sentence_id IN (
        SELECT se.id
        FROM sentences se
        JOIN segments sg ON sg.id = se.segment_id
        WHERE sg.passage_id = ?
      )
    `).run(id);
    db.prepare("DELETE FROM passages WHERE id = ?").run(id);
    return images;
  });
}

function normalizeWord(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/^[^a-z'-]+|[^a-z'-]+$/g, "");
}

function wordCandidates(word) {
  const normalized = normalizeWord(word);
  const candidates = [normalized];
  if (normalized.endsWith("'s")) candidates.push(normalized.slice(0, -2));
  if (normalized.endsWith("ies")) candidates.push(`${normalized.slice(0, -3)}y`);
  if (normalized.endsWith("ing")) {
    candidates.push(normalized.slice(0, -3));
    candidates.push(`${normalized.slice(0, -3)}e`);
  }
  if (normalized.endsWith("ed")) {
    candidates.push(normalized.slice(0, -2));
    candidates.push(normalized.slice(0, -1));
  }
  if (normalized.endsWith("es")) candidates.push(normalized.slice(0, -2));
  if (normalized.endsWith("s")) candidates.push(normalized.slice(0, -1));
  return [...new Set(candidates.filter(Boolean))];
}

function inferPartOfSpeech(row) {
  if (row.pos) return row.pos;
  const source = `${row.translation || ""}\n${row.definition || ""}`;
  const matches = source.match(
    /\b(?:adj|adv|n|v|prep|conj|pron|num|art|aux|modal|interj|det)\./gi
  );
  return [...new Set((matches || []).map((item) => item.toLowerCase()))].join(
    " · "
  );
}

export function lookupWord(input) {
  const query = db.prepare("SELECT * FROM dictionary WHERE word = ? COLLATE NOCASE");
  let row;
  for (const candidate of wordCandidates(input)) {
    row = query.get(candidate);
    if (row) break;
  }
  const normalized = normalizeWord(input);
  if (!row) {
    return {
      word: normalized,
      headword: normalized,
      found: false,
      phonetic: "",
      definitions: [],
      tags: [],
      exchange: ""
    };
  }
  return {
    word: normalized,
    headword: row.word,
    found: true,
    phonetic: row.phonetic || "",
    definitions: String(row.translation || row.definition || "")
      .split(/\n+/)
      .map((item) => item.trim())
      .filter(Boolean),
    englishDefinition: row.definition || "",
    partOfSpeech: inferPartOfSpeech(row),
    tags: String(row.tag || "")
      .split(/\s+/)
      .filter(Boolean),
    exchange: row.exchange || "",
    frequency: row.frq || row.bnc || null,
    cet6: /\bcet6\b/i.test(row.tag || "")
  };
}

export function getContextCache(word, sentence) {
  const row = db
    .prepare(
      "SELECT result_json FROM word_context_cache WHERE word = ? AND sentence = ?"
    )
    .get(normalizeWord(word), sentence);
  return row ? JSON.parse(row.result_json) : null;
}

export function setContextCache(word, sentence, result) {
  db.prepare(`
    INSERT INTO word_context_cache (word, sentence, result_json, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(word, sentence)
    DO UPDATE SET result_json = excluded.result_json, created_at = excluded.created_at
  `).run(normalizeWord(word), sentence, JSON.stringify(result), now());
}

export function saveStudyWord({
  headword,
  state = "learning",
  contextMeaning = "",
  sentenceId = null,
  highlightColor
}) {
  const word = normalizeWord(headword);
  const timestamp = now();
  const existing = db
    .prepare(
      "SELECT highlight_color FROM study_words WHERE headword = ? COLLATE NOCASE"
    )
    .get(word);
  const color = highlightColors.has(highlightColor)
    ? highlightColor
    : existing?.highlight_color || "yellow";
  db.prepare(`
    INSERT INTO study_words (
      headword, state, context_meaning, source_sentence_id, highlight_color,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(headword) DO UPDATE SET
      state = excluded.state,
      context_meaning = CASE
        WHEN excluded.context_meaning = '' THEN study_words.context_meaning
        ELSE excluded.context_meaning
      END,
      source_sentence_id = COALESCE(excluded.source_sentence_id, study_words.source_sentence_id),
      highlight_color = excluded.highlight_color,
      updated_at = excluded.updated_at
  `).run(
    word,
    state,
    contextMeaning,
    sentenceId,
    color,
    timestamp,
    timestamp
  );
  return getStudyWord(word);
}

export function getStudyWord(headword) {
  const row = db
    .prepare("SELECT * FROM study_words WHERE headword = ? COLLATE NOCASE")
    .get(normalizeWord(headword));
  if (!row) return null;
  const dictionary = lookupWord(row.headword);
  let source = null;
  if (row.source_sentence_id) {
    source = db
      .prepare(`
        SELECT se.english_text, se.chinese_text, sg.passage_id, p.title
        FROM sentences se
        JOIN segments sg ON sg.id = se.segment_id
        JOIN passages p ON p.id = sg.passage_id
        WHERE se.id = ?
      `)
      .get(row.source_sentence_id);
  }
  return {
    headword: row.headword,
    state: row.state,
    contextMeaning: row.context_meaning,
    meaningHighlighted: Boolean(row.meaning_highlighted),
    meaningHighlights: normalizeMeaningHighlights(row.meaning_highlights_json),
    highlightColor: highlightColors.has(row.highlight_color)
      ? row.highlight_color
      : "yellow",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    dictionary,
    source: source
      ? {
          english: source.english_text,
          chinese: source.chinese_text,
          sentenceId: row.source_sentence_id,
          passageId: source.passage_id,
          passageTitle: source.title
        }
      : null
  };
}

export function listStudyWords({ state, query } = {}) {
  let sql = "SELECT headword FROM study_words WHERE 1 = 1";
  const params = [];
  if (state) {
    sql += " AND state = ?";
    params.push(state);
  }
  if (query) {
    sql += " AND headword LIKE ?";
    params.push(`%${query}%`);
  }
  sql += " ORDER BY created_at DESC, headword COLLATE NOCASE ASC";
  return db.prepare(sql).all(...params).map((row) => getStudyWord(row.headword));
}

export function setStudyWordColor(headword, highlightColor) {
  const word = normalizeWord(headword);
  if (!highlightColors.has(highlightColor)) return null;
  const result = db
    .prepare(`
      UPDATE study_words
      SET highlight_color = ?, updated_at = ?
      WHERE headword = ? COLLATE NOCASE
    `)
    .run(highlightColor, now(), word);
  return result.changes ? getStudyWord(word) : null;
}

export function setStudyWordMeaningHighlight(headword, meaningHighlights) {
  const word = normalizeWord(headword);
  const ranges = normalizeMeaningHighlights(meaningHighlights);
  const result = db.prepare(`
    UPDATE study_words
    SET meaning_highlighted = ?, meaning_highlights_json = ?, updated_at = ?
    WHERE headword = ? COLLATE NOCASE
  `).run(ranges.length ? 1 : 0, JSON.stringify(ranges), now(), word);
  return result.changes ? getStudyWord(word) : null;
}

export function restoreStudyWord({
  headword,
  state = "learning",
  contextMeaning = "",
  sentenceId = null,
  highlightColor = "yellow",
  meaningHighlighted = false,
  meaningHighlights = [],
  createdAt,
  updatedAt
}) {
  const word = normalizeWord(headword);
  const timestamp = now();
  const color = highlightColors.has(highlightColor)
    ? highlightColor
    : "yellow";
  const ranges = normalizeMeaningHighlights(meaningHighlights);
  db.prepare(`
    INSERT INTO study_words (
      headword, state, context_meaning, source_sentence_id, highlight_color,
      meaning_highlighted, meaning_highlights_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(headword) DO UPDATE SET
      state = excluded.state,
      context_meaning = excluded.context_meaning,
      source_sentence_id = excluded.source_sentence_id,
      highlight_color = excluded.highlight_color,
      meaning_highlighted = excluded.meaning_highlighted,
      meaning_highlights_json = excluded.meaning_highlights_json,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at
  `).run(
    word,
    state,
    contextMeaning,
    sentenceId,
    color,
    ranges.length || meaningHighlighted ? 1 : 0,
    JSON.stringify(ranges),
    createdAt || timestamp,
    updatedAt || createdAt || timestamp
  );
  return getStudyWord(word);
}

export function removeStudyWord(headword) {
  const word = normalizeWord(headword);
  const removed = getStudyWord(word);
  if (!removed) return null;
  db.prepare("DELETE FROM study_words WHERE headword = ? COLLATE NOCASE").run(
    word
  );
  return removed;
}

export function getManualWord(headword) {
  const row = db
    .prepare(`
      SELECT mw.*, f.name AS folder_name
      FROM manual_words mw
      LEFT JOIN manual_word_folders f ON f.id = mw.folder_id
      WHERE mw.headword = ? COLLATE NOCASE
    `)
    .get(normalizeWord(headword));
  if (!row) return null;
  return {
    headword: row.headword,
    state: row.state,
    contextMeaning: row.note,
    meaningHighlighted: Boolean(row.meaning_highlighted),
    meaningHighlights: normalizeMeaningHighlights(row.meaning_highlights_json),
    highlightColor: highlightColors.has(row.highlight_color)
      ? row.highlight_color
      : "yellow",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    dictionary: lookupWord(row.headword),
    source: null,
    collection: "manual",
    folder: {
      id: row.folder_id || defaultManualFolderId,
      name: row.folder_name || "Inbox"
    }
  };
}

export function listManualWordFolders() {
  return db.prepare(`
    SELECT f.id, f.name, f.created_at, f.updated_at, COUNT(mw.headword) AS word_count
    FROM manual_word_folders f
    LEFT JOIN manual_words mw ON mw.folder_id = f.id
    GROUP BY f.id
    ORDER BY CASE WHEN f.id = ? THEN 0 ELSE 1 END, f.created_at ASC
  `).all(defaultManualFolderId).map((row) => ({
    id: row.id,
    name: row.name,
    wordCount: row.word_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
}

export function createManualWordFolder(name) {
  const value = String(name || "").trim().replace(/\s+/g, " ");
  if (!value || value.length > 40) return null;
  const existing = db
    .prepare("SELECT id FROM manual_word_folders WHERE name = ? COLLATE NOCASE")
    .get(value);
  if (existing) return { duplicate: true, folder: listManualWordFolders().find((item) => item.id === existing.id) };
  const id = randomUUID();
  const timestamp = now();
  db.prepare(`
    INSERT INTO manual_word_folders (id, name, created_at, updated_at)
    VALUES (?, ?, ?, ?)
  `).run(id, value, timestamp, timestamp);
  return {
    duplicate: false,
    folder: listManualWordFolders().find((item) => item.id === id)
  };
}

export function renameManualWordFolder(id, name) {
  const folderId = String(id || "").trim();
  const value = String(name || "").trim().replace(/\s+/g, " ");
  if (folderId === defaultManualFolderId) return { protected: true };
  if (!value || value.length > 40) return { invalid: true };
  const folder = db
    .prepare("SELECT id FROM manual_word_folders WHERE id = ?")
    .get(folderId);
  if (!folder) return { missing: true };
  const duplicate = db
    .prepare(
      "SELECT id FROM manual_word_folders WHERE name = ? COLLATE NOCASE AND id <> ?"
    )
    .get(value, folderId);
  if (duplicate) return { duplicate: true };
  db.prepare(`
    UPDATE manual_word_folders
    SET name = ?, updated_at = ?
    WHERE id = ?
  `).run(value, now(), folderId);
  return {
    folder: listManualWordFolders().find((item) => item.id === folderId)
  };
}

export function deleteManualWordFolder(id) {
  const folderId = String(id || "").trim();
  if (folderId === defaultManualFolderId) return { protected: true };
  const folder = listManualWordFolders().find((item) => item.id === folderId);
  if (!folder) return { missing: true };
  return transaction(() => {
    const deletedWords = db
      .prepare("DELETE FROM manual_words WHERE folder_id = ?")
      .run(folderId);
    db.prepare("DELETE FROM manual_word_folders WHERE id = ?").run(folderId);
    return {
      folder,
      deletedWordCount: Number(deletedWords.changes || 0)
    };
  });
}

export function listManualWords({ state, query } = {}) {
  let sql = "SELECT headword FROM manual_words WHERE 1 = 1";
  const params = [];
  if (state) {
    sql += " AND state = ?";
    params.push(state);
  }
  if (query) {
    sql += " AND headword LIKE ?";
    params.push(`%${query}%`);
  }
  sql += " ORDER BY created_at DESC, headword COLLATE NOCASE ASC";
  return db.prepare(sql).all(...params).map((row) => getManualWord(row.headword));
}

export function saveManualWord({
  headword,
  note,
  state,
  highlightColor,
  folderId
}) {
  const word = normalizeWord(headword);
  if (!word) return null;
  const existing = db
    .prepare("SELECT * FROM manual_words WHERE headword = ? COLLATE NOCASE")
    .get(word);
  const timestamp = now();
  const nextState = ["learning", "mastered"].includes(state)
    ? state
    : existing?.state || "learning";
  const nextColor = highlightColors.has(highlightColor)
    ? highlightColor
    : existing?.highlight_color || "yellow";
  const nextNote = note === undefined ? existing?.note || "" : String(note).trim();
  const requestedFolderId =
    folderId === undefined ? existing?.folder_id || defaultManualFolderId : folderId;
  const validFolder = db
    .prepare("SELECT id FROM manual_word_folders WHERE id = ?")
    .get(requestedFolderId);
  const nextFolderId = validFolder?.id || defaultManualFolderId;
  db.prepare(`
    INSERT INTO manual_words (
      headword, note, state, highlight_color, folder_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(headword) DO UPDATE SET
      note = excluded.note,
      state = excluded.state,
      highlight_color = excluded.highlight_color,
      folder_id = excluded.folder_id,
      updated_at = excluded.updated_at
  `).run(
    word,
    nextNote,
    nextState,
    nextColor,
    nextFolderId,
    existing?.created_at || timestamp,
    timestamp
  );
  return getManualWord(word);
}

export function setManualWordColor(headword, highlightColor) {
  const word = normalizeWord(headword);
  if (!highlightColors.has(highlightColor)) return null;
  const result = db.prepare(`
    UPDATE manual_words
    SET highlight_color = ?, updated_at = ?
    WHERE headword = ? COLLATE NOCASE
  `).run(highlightColor, now(), word);
  return result.changes ? getManualWord(word) : null;
}

export function setManualWordMeaningHighlight(headword, meaningHighlights) {
  const word = normalizeWord(headword);
  const ranges = normalizeMeaningHighlights(meaningHighlights);
  const result = db.prepare(`
    UPDATE manual_words
    SET meaning_highlighted = ?, meaning_highlights_json = ?, updated_at = ?
    WHERE headword = ? COLLATE NOCASE
  `).run(ranges.length ? 1 : 0, JSON.stringify(ranges), now(), word);
  return result.changes ? getManualWord(word) : null;
}

export function removeManualWord(headword) {
  const word = normalizeWord(headword);
  const removed = getManualWord(word);
  if (!removed) return null;
  db.prepare("DELETE FROM manual_words WHERE headword = ? COLLATE NOCASE").run(
    word
  );
  return removed;
}

const activeWordDrillId = "active";

function normalizeDrillCollection(collection) {
  return collection === "manual" ? "manual" : "reading";
}

function normalizeDrillColor(colorFilter) {
  return colorFilter === "all" || highlightColors.has(colorFilter)
    ? colorFilter
    : "all";
}

function drillFolderKey(word, collection) {
  if (collection === "manual") return word.folder?.id || defaultManualFolderId;
  return word.source?.passageId || "__unfiled";
}

function drillFolderTitle(word, collection) {
  if (collection === "manual") return word.folder?.name || "Inbox";
  return word.source?.passageTitle || "Unfiled";
}

function drillWord(headword, collection) {
  const word =
    collection === "manual"
      ? getManualWord(headword)
      : getStudyWord(headword);
  if (!word) return null;
  const definitions = word.dictionary?.definitions || [];
  return {
    headword: word.headword,
    state: word.state,
    meaning:
      word.contextMeaning ||
      definitions.slice(0, 2).join("；") ||
      "No meaning saved",
    phonetic: word.dictionary?.phonetic || "",
    highlightColor: word.highlightColor || "yellow"
  };
}

export function listWordDrillFolders(collection = "reading") {
  const source = normalizeDrillCollection(collection);
  const words = source === "manual" ? listManualWords() : listStudyWords();
  const folders = new Map();

  if (source === "manual") {
    for (const folder of listManualWordFolders()) {
      folders.set(folder.id, {
        id: folder.id,
        title: folder.name,
        learningCount: 0,
        totalCount: 0,
        colorCounts: {}
      });
    }
  }

  for (const word of words) {
    const id = drillFolderKey(word, source);
    if (!folders.has(id)) {
      folders.set(id, {
        id,
        title: drillFolderTitle(word, source),
        learningCount: 0,
        totalCount: 0,
        colorCounts: {}
      });
    }
    const folder = folders.get(id);
    const color = normalizeDrillColor(word.highlightColor);
    if (!folder.colorCounts[color]) {
      folder.colorCounts[color] = { learningCount: 0, totalCount: 0 };
    }
    folder.totalCount += 1;
    folder.colorCounts[color].totalCount += 1;
    if (word.state === "learning") {
      folder.learningCount += 1;
      folder.colorCounts[color].learningCount += 1;
    }
  }

  return {
    collection: source,
    folders: [...folders.values()]
  };
}

function wordDrillRow() {
  return db
    .prepare("SELECT * FROM word_drill_sessions WHERE id = ?")
    .get(activeWordDrillId);
}

function parseDrillJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function getWordDrillSession() {
  const row = wordDrillRow();
  if (!row) return null;
  const collection = normalizeDrillCollection(row.collection);
  const colorFilter = normalizeDrillColor(row.color_filter);
  const currentFolder = listWordDrillFolders(collection).folders.find(
    (folder) => folder.id === row.folder_id
  );
  const folderTitle = currentFolder?.title || row.folder_title;
  if (folderTitle !== row.folder_title) {
    db.prepare(`
      UPDATE word_drill_sessions
      SET folder_title = ?, updated_at = ?
      WHERE id = ?
    `).run(folderTitle, now(), row.id);
  }
  const headwords = parseDrillJson(row.words_json, []);
  const answers = parseDrillJson(row.answers_json, {});
  const corrections = parseDrillJson(row.corrections_json, {});
  const results = parseDrillJson(row.results_json, []);
  const words = headwords
    .map((headword) => drillWord(headword, collection))
    .filter(Boolean);
  const correctCount = results.filter((result) => result.correct).length;
  return {
    id: row.id,
    collection,
    folderId: row.folder_id,
    folderTitle,
    colorFilter,
    round: row.round_number,
    initialTotal: row.initial_total,
    phase: row.phase,
    answers,
    corrections,
    elapsedSeconds: Math.max(0, Number(row.elapsed_seconds) || 0),
    results,
    correctCount,
    errorCount: Math.max(0, results.length - correctCount),
    words,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function startWordDrillSession({ collection, folderId, colorFilter }) {
  const source = normalizeDrillCollection(collection);
  const selectedColor = normalizeDrillColor(colorFilter);
  const selectedFolder = listWordDrillFolders(source).folders.find(
    (folder) => folder.id === folderId
  );
  if (!selectedFolder) return { missing: true };
  const words = (source === "manual" ? listManualWords() : listStudyWords())
    .filter(
      (word) =>
        word.state === "learning" &&
        drillFolderKey(word, source) === folderId &&
        (selectedColor === "all" || word.highlightColor === selectedColor)
    )
    .map((word) => word.headword);
  if (!words.length) return { empty: true, folder: selectedFolder };

  const timestamp = now();
  db.prepare(`
    INSERT INTO word_drill_sessions (
      id, collection, folder_id, folder_title, color_filter, round_number,
      initial_total, words_json, answers_json, corrections_json, results_json,
      elapsed_seconds, phase, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, '{}', '{}', '[]', 0, 'input', ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      collection = excluded.collection,
      folder_id = excluded.folder_id,
      folder_title = excluded.folder_title,
      color_filter = excluded.color_filter,
      round_number = 1,
      initial_total = excluded.initial_total,
      words_json = excluded.words_json,
      answers_json = '{}',
      corrections_json = '{}',
      results_json = '[]',
      elapsed_seconds = 0,
      phase = 'input',
      created_at = excluded.created_at,
      updated_at = excluded.updated_at
  `).run(
    activeWordDrillId,
    source,
    folderId,
    selectedFolder.title,
    selectedColor,
    words.length,
    JSON.stringify(words),
    timestamp,
    timestamp
  );
  return { session: getWordDrillSession() };
}

export function getWordDrillWorksheetData() {
  const row = wordDrillRow();
  if (!row) return null;
  const collection = normalizeDrillCollection(row.collection);
  const folder = listWordDrillFolders(collection).folders.find(
    (item) => item.id === row.folder_id
  );
  if (!folder) return null;
  const words = (collection === "manual" ? listManualWords() : listStudyWords())
    .filter(
      (word) =>
        word.state === "learning" &&
        drillFolderKey(word, collection) === row.folder_id
    )
    .map((word) => drillWord(word.headword, collection))
    .filter(Boolean);
  return {
    collection,
    folderId: row.folder_id,
    folderTitle: folder.title,
    words
  };
}

export function saveWordDrillAnswers(answers, corrections, elapsedSeconds) {
  const row = wordDrillRow();
  if (!row) return null;
  const headwords = new Set(parseDrillJson(row.words_json, []));
  const sanitizeEntries = (entries) => {
    const sanitized = {};
    for (const [headword, value] of Object.entries(entries || {})) {
      if (headwords.has(headword)) {
        sanitized[headword] = String(value || "").slice(0, 80);
      }
    }
    return sanitized;
  };
  const nextAnswers = answers === undefined
    ? parseDrillJson(row.answers_json, {})
    : sanitizeEntries(answers);
  const nextCorrections = corrections === undefined
    ? parseDrillJson(row.corrections_json, {})
    : sanitizeEntries(corrections);
  const nextElapsed = elapsedSeconds === undefined
    ? Math.max(0, Number(row.elapsed_seconds) || 0)
    : Math.max(0, Math.floor(Number(elapsedSeconds) || 0));
  db.prepare(`
    UPDATE word_drill_sessions
    SET answers_json = ?, corrections_json = ?, elapsed_seconds = ?, updated_at = ?
    WHERE id = ?
  `).run(
    JSON.stringify(nextAnswers),
    JSON.stringify(nextCorrections),
    nextElapsed,
    now(),
    activeWordDrillId
  );
  return getWordDrillSession();
}

export function submitWordDrillSession() {
  const row = wordDrillRow();
  if (!row) return null;
  const headwords = parseDrillJson(row.words_json, []);
  const answers = parseDrillJson(row.answers_json, {});
  const results = headwords.map((headword) => {
    const answer = String(answers[headword] || "").trim();
    return {
      headword,
      answer,
      correct: answer.toLocaleLowerCase("en") === headword.toLocaleLowerCase("en")
    };
  });
  const phase = results.every((result) => result.correct)
    ? "complete"
    : "review";
  db.prepare(`
    UPDATE word_drill_sessions
    SET results_json = ?, phase = ?, updated_at = ?
    WHERE id = ?
  `).run(JSON.stringify(results), phase, now(), activeWordDrillId);
  return getWordDrillSession();
}

export function advanceWordDrillRound() {
  const row = wordDrillRow();
  if (!row) return null;
  const results = parseDrillJson(row.results_json, []);
  const errors = results
    .filter((result) => !result.correct)
    .map((result) => result.headword);
  if (!errors.length) return getWordDrillSession();
  db.prepare(`
    UPDATE word_drill_sessions
    SET round_number = round_number + 1,
        words_json = ?, answers_json = '{}', corrections_json = '{}', results_json = '[]',
        phase = 'input', updated_at = ?
    WHERE id = ?
  `).run(JSON.stringify(errors), now(), activeWordDrillId);
  return getWordDrillSession();
}

function setDrillWordState(collection, headword, state) {
  if (collection === "manual") {
    return saveManualWord({ headword, state });
  }
  return saveStudyWord({ headword, state });
}

export function setWordDrillWordState(headword, state) {
  const row = wordDrillRow();
  if (!row || !["learning", "mastered"].includes(state)) return null;
  const headwords = parseDrillJson(row.words_json, []);
  if (!headwords.some((word) => word.toLowerCase() === String(headword).toLowerCase())) {
    return null;
  }
  setDrillWordState(row.collection, headword, state);
  db.prepare(`
    UPDATE word_drill_sessions SET updated_at = ? WHERE id = ?
  `).run(now(), activeWordDrillId);
  return getWordDrillSession();
}

export function masterCorrectWordDrillWords() {
  const row = wordDrillRow();
  if (!row) return null;
  const results = parseDrillJson(row.results_json, []);
  transaction(() => {
    for (const result of results) {
      if (result.correct) {
        setDrillWordState(row.collection, result.headword, "mastered");
      }
    }
    db.prepare(`
      UPDATE word_drill_sessions SET updated_at = ? WHERE id = ?
    `).run(now(), activeWordDrillId);
  });
  return getWordDrillSession();
}

export function recordUsage({
  passageId = null,
  purpose,
  model,
  promptTokens = 0,
  completionTokens = 0,
  estimatedCny = 0
}) {
  db.prepare(`
    INSERT INTO usage_records (
      id, passage_id, purpose, model, prompt_tokens,
      completion_tokens, estimated_cny, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    passageId,
    purpose,
    model,
    promptTokens,
    completionTokens,
    estimatedCny,
    now()
  );
}

export function getUsageSummary() {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const row = db
    .prepare(`
      SELECT
        COUNT(*) AS request_count,
        COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
        COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
        COALESCE(SUM(estimated_cny), 0) AS estimated_cny
      FROM usage_records
      WHERE created_at >= ?
    `)
    .get(start.toISOString());
  return {
    requestCount: row.request_count,
    promptTokens: row.prompt_tokens,
    completionTokens: row.completion_tokens,
    estimatedCny: Number(row.estimated_cny.toFixed(4))
  };
}

export function dictionaryCount() {
  return db.prepare("SELECT COUNT(*) AS count FROM dictionary").get().count;
}

function mapImage(row) {
  return {
    id: row.id,
    fileName: row.file_name,
    pageOrder: row.page_order,
    width: row.width,
    height: row.height,
    originalUrl: `/media/${row.original_path.replaceAll("\\", "/")}`,
    processedUrl: `/media/${row.processed_path.replaceAll("\\", "/")}`
  };
}

function mapSentence(row) {
  return {
    id: row.id,
    english: row.english_text,
    chinese: row.chinese_text,
    translationStatus: row.translation_status,
    uncertain: Boolean(row.uncertain),
    order: row.order_index
  };
}

function mapPassage(row, images, segments) {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    sourceType: row.source_type,
    rawText: row.raw_text,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastStudiedAt: row.last_studied_at,
    progress: {
      lastSentenceId: row.last_sentence_id || null,
      bookmarkSentenceId: row.bookmark_sentence_id || null
    },
    images,
    segments
  };
}

const seedWords = [
  ["sustainable", "sə'steɪnəb(ə)l", "adj. 可持续的；可以维持的", "cet6", "s:192"],
  ["initiative", "ɪ'nɪʃətɪv", "n. 倡议；主动性；主动权", "cet4 cet6", "s:268"],
  ["decline", "dɪ'klaɪn", "v. 下降；谢绝 n. 衰退；下降", "cet4 cet6", "d:declined/p:declined/i:declining/3:declines"],
  ["urban", "'ɜːb(ə)n", "adj. 城市的；都市的", "cet4 cet6", ""],
  ["pollinator", "'pɒlɪneɪtə", "n. 传粉者；授粉昆虫", "cet6", "s:pollinators"],
  ["essential", "ɪ'senʃ(ə)l", "adj. 必不可少的；本质的 n. 必需品", "cet4 cet6", ""],
  ["habitat", "'hæbɪtæt", "n. 栖息地；生存环境", "cet4 cet6", "s:habitats"],
  ["restore", "rɪ'stɔː", "v. 恢复；修复；归还", "cet4 cet6", "d:restored/p:restored/i:restoring/3:restores"],
  ["community", "kə'mjuːnətɪ", "n. 社区；群体；共同体", "cet4 cet6", "s:communities"],
  ["evidence", "'evɪd(ə)ns", "n. 证据；迹象", "cet4 cet6", ""],
  ["impact", "'ɪmpækt", "n. 影响；冲击 v. 产生影响", "cet4 cet6", ""],
  ["contribute", "kən'trɪbjuːt", "v. 贡献；促成；投稿", "cet4 cet6", "d:contributed/p:contributed/i:contributing/3:contributes"],
  ["significant", "sɪg'nɪfɪk(ə)nt", "adj. 重要的；显著的；意味深长的", "cet4 cet6", ""],
  ["approach", "ə'prəʊtʃ", "n. 方法；接近 v. 接近；着手处理", "cet4 cet6", ""],
  ["maintain", "meɪn'teɪn", "v. 维持；保养；坚持认为", "cet4 cet6", ""]
];

const seedStatement = db.prepare(`
  INSERT OR IGNORE INTO dictionary (word, phonetic, translation, tag, exchange)
  VALUES (?, ?, ?, ?, ?)
`);
transaction(() => {
  for (const word of seedWords) seedStatement.run(...word);
});

export function createDemoPassage() {
  const passage = createPassage({ title: "城市里的蜜蜂", status: "ready" });
  const content = {
    title: "城市里的蜜蜂",
    sourceType: "dialogue",
    segments: [
      {
        type: "speaker",
        speaker: "Maya",
        text: "Many people assume that bees cannot thrive in cities, but recent evidence suggests the opposite.",
        sentences: [
          {
            english:
              "Many people assume that bees cannot thrive in cities, but recent evidence suggests the opposite.",
            chinese:
              "许多人以为蜜蜂无法在城市中繁衍，但近期证据表明事实恰恰相反。"
          }
        ]
      },
      {
        type: "speaker",
        speaker: "Daniel",
        text: "Urban gardens provide a surprising variety of plants, and that diversity is essential for pollinators.",
        sentences: [
          {
            english:
              "Urban gardens provide a surprising variety of plants, and that diversity is essential for pollinators.",
            chinese:
              "城市花园提供了种类丰富得出人意料的植物，而这种多样性对传粉昆虫至关重要。"
          }
        ]
      },
      {
        type: "speaker",
        speaker: "Maya",
        text: "That is why several communities have launched initiatives to restore small habitats on rooftops and unused land.",
        sentences: [
          {
            english:
              "That is why several communities have launched initiatives to restore small habitats on rooftops and unused land.",
            chinese:
              "因此，一些社区发起了倡议，在屋顶和闲置土地上恢复小型栖息地。"
          }
        ]
      },
      {
        type: "speaker",
        speaker: "Daniel",
        text: "The approach will not solve every environmental problem, but it can make a significant contribution.",
        sentences: [
          {
            english:
              "The approach will not solve every environmental problem, but it can make a significant contribution.",
            chinese:
              "这种方法无法解决所有环境问题，但能够作出重要贡献。"
          }
        ]
      }
    ]
  };
  return replacePassageContent(passage.id, content, "ready");
}
