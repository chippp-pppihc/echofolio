export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(path, { ...options, headers });
  if (response.status === 204) return null;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      body.error || `Request failed (${response.status})`,
      response.status,
      body
    );
  }
  return body;
}

async function requestDownload(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(
      body.error || `Request failed (${response.status})`,
      response.status,
      body
    );
  }
  const contentType = response.headers.get("Content-Type") || "";
  if (
    !contentType.includes(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
  ) {
    throw new ApiError(
      "The export service is not ready. Restart EchoFolio and try again.",
      409,
      {}
    );
  }
  const disposition = response.headers.get("Content-Disposition") || "";
  const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const blob = await response.blob();
  const signature = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  if (
    signature.length !== 4 ||
    signature[0] !== 0x50 ||
    signature[1] !== 0x4b ||
    signature[2] !== 0x03 ||
    signature[3] !== 0x04
  ) {
    throw new ApiError("The worksheet file is invalid. Try again.", 500, {});
  }
  return {
    blob,
    fileName: encodedName
      ? decodeURIComponent(encodedName)
      : "EchoFolio Word Drill.docx"
  };
}

export const api = {
  status: () => request("/api/status"),
  passages: () => request("/api/passages"),
  currentStudy: () => request("/api/current-study"),
  passage: (id) => request(`/api/passages/${id}`),
  saveProgress: (id, sentenceId = null) =>
    request(`/api/passages/${id}/progress`, {
      method: "PUT",
      body: JSON.stringify({ sentenceId })
    }),
  saveBookmark: (id, sentenceId = null) =>
    request(`/api/passages/${id}/bookmark`, {
      method: "PUT",
      body: JSON.stringify({ sentenceId })
    }),
  importPassage: (formData) =>
    request("/api/passages/import", { method: "POST", body: formData }),
  retryPassage: (id) =>
    request(`/api/passages/${id}/retry`, { method: "POST" }),
  updatePassage: (id, data) =>
    request(`/api/passages/${id}`, {
      method: "PUT",
      body: JSON.stringify(data)
    }),
  renamePassage: (id, title) =>
    request(`/api/passages/${id}/title`, {
      method: "PATCH",
      body: JSON.stringify({ title })
    }),
  completePassage: (id) =>
    request(`/api/passages/${id}/complete`, { method: "POST" }),
  deletePassage: (id) =>
    request(`/api/passages/${id}`, { method: "DELETE" }),
  createDemo: () => request("/api/demo", { method: "POST" }),
  dictionary: (word) =>
    request(`/api/dictionary/${encodeURIComponent(word)}`),
  analyzeContext: (data) =>
    request("/api/dictionary/context", {
      method: "POST",
      body: JSON.stringify(data)
    }),
  vocabulary: (params = {}) => {
    const query = new URLSearchParams(params);
    return request(`/api/vocabulary?${query}`);
  },
  saveWord: (word, data) =>
    request(`/api/vocabulary/${encodeURIComponent(word)}`, {
      method: "PUT",
      body: JSON.stringify(data)
    }),
  changeWordColor: (word, highlightColor) =>
    request(`/api/vocabulary/${encodeURIComponent(word)}/color`, {
      method: "PATCH",
      body: JSON.stringify({ highlightColor })
    }),
  changeWordMeaningHighlights: (word, meaningHighlights) =>
    request(`/api/vocabulary/${encodeURIComponent(word)}/meaning-highlight`, {
      method: "PATCH",
      body: JSON.stringify({ meaningHighlights })
    }),
  restoreWord: (word) =>
    request(`/api/vocabulary/${encodeURIComponent(word.headword)}/restore`, {
      method: "POST",
      body: JSON.stringify({
        state: word.state,
        contextMeaning: word.contextMeaning,
        sentenceId: word.source?.sentenceId || null,
        highlightColor: word.highlightColor,
        meaningHighlighted: Boolean(word.meaningHighlighted),
        meaningHighlights: word.meaningHighlights || [],
        createdAt: word.createdAt,
        updatedAt: word.updatedAt
      })
    }),
  removeWord: (word) =>
    request(`/api/vocabulary/${encodeURIComponent(word)}`, {
      method: "DELETE"
    }),
  manualVocabulary: (params = {}) => {
    const query = new URLSearchParams(params);
    return request(`/api/manual-vocabulary?${query}`);
  },
  manualVocabularyFolders: () => request("/api/manual-vocabulary-folders"),
  createManualVocabularyFolder: (name) =>
    request("/api/manual-vocabulary-folders", {
      method: "POST",
      body: JSON.stringify({ name })
    }),
  renameManualVocabularyFolder: (id, name) =>
    request(`/api/manual-vocabulary-folders/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ name })
    }),
  deleteManualVocabularyFolder: (id) =>
    request(`/api/manual-vocabulary-folders/${encodeURIComponent(id)}`, {
      method: "DELETE"
    }),
  saveManualWord: (word, data = {}) =>
    request(`/api/manual-vocabulary/${encodeURIComponent(word)}`, {
      method: "PUT",
      body: JSON.stringify(data)
    }),
  changeManualWordColor: (word, highlightColor) =>
    request(`/api/manual-vocabulary/${encodeURIComponent(word)}/color`, {
      method: "PATCH",
      body: JSON.stringify({ highlightColor })
    }),
  changeManualWordMeaningHighlights: (word, meaningHighlights) =>
    request(
      `/api/manual-vocabulary/${encodeURIComponent(word)}/meaning-highlight`,
      {
        method: "PATCH",
        body: JSON.stringify({ meaningHighlights })
      }
    ),
  removeManualWord: (word) =>
    request(`/api/manual-vocabulary/${encodeURIComponent(word)}`, {
      method: "DELETE"
    }),
  wordDrillFolders: (collection = "reading") =>
    request(
      `/api/word-drill/folders?collection=${encodeURIComponent(collection)}`,
      { cache: "no-store" }
    ),
  wordDrillSession: () => request("/api/word-drill/session"),
  downloadWordDrillWorksheet: () =>
    requestDownload("/api/word-drill/session/worksheet"),
  startWordDrill: (collection, folderId, colorFilter = "all") =>
    request("/api/word-drill/session", {
      method: "POST",
      body: JSON.stringify({ collection, folderId, colorFilter })
    }),
  saveWordDrillAnswers: (answers) =>
    request("/api/word-drill/session", {
      method: "PATCH",
      body: JSON.stringify({ answers })
    }),
  saveWordDrillProgress: (progress) =>
    request("/api/word-drill/session", {
      method: "PATCH",
      body: JSON.stringify(progress)
    }),
  submitWordDrill: () =>
    request("/api/word-drill/session/submit", { method: "POST" }),
  nextWordDrillRound: () =>
    request("/api/word-drill/session/next-round", { method: "POST" }),
  masterCorrectWordDrillWords: () =>
    request("/api/word-drill/session/master-correct", { method: "POST" }),
  setWordDrillState: (word, state) =>
    request(`/api/word-drill/session/words/${encodeURIComponent(word)}`, {
      method: "PATCH",
      body: JSON.stringify({ state })
    }),
  settings: () => request("/api/settings"),
  saveSettings: (data) =>
    request("/api/settings", {
      method: "PUT",
      body: JSON.stringify(data)
    }),
  usage: () => request("/api/usage")
};
