import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import sharp from "sharp";

process.env.TINGYE_DATA_DIR = path.join(
  os.tmpdir(),
  `tingye-test-${randomUUID()}`
);
process.env.TINGYE_ENV_FILE = path.join(
  process.env.TINGYE_DATA_DIR,
  ".env.local"
);

const { app } = await import("./index.mjs");

function listen() {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

test("core local API flow works without a cloud key", async () => {
  const server = await listen();
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const statusResponse = await fetch(`${base}/api/status`);
    assert.equal(statusResponse.status, 200);
    const status = await statusResponse.json();
    assert.equal(status.configured, false);
    assert.ok(status.dictionaryCount >= 10);

    const demoResponse = await fetch(`${base}/api/demo`, { method: "POST" });
    assert.equal(demoResponse.status, 201);
    const demo = await demoResponse.json();
    assert.equal(demo.status, "ready");
    assert.ok(demo.segments.length >= 3);

    const progressResponse = await fetch(
      `${base}/api/passages/${demo.id}/progress`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sentenceId: demo.segments[1].sentences[0].id
        })
      }
    );
    assert.equal(progressResponse.status, 200);

    const bookmarkResponse = await fetch(
      `${base}/api/passages/${demo.id}/bookmark`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sentenceId: demo.segments[2].sentences[0].id
        })
      }
    );
    assert.equal(bookmarkResponse.status, 200);
    const bookmarked = await bookmarkResponse.json();
    assert.equal(
      bookmarked.progress.bookmarkSentenceId,
      demo.segments[2].sentences[0].id
    );

    const currentStudyResponse = await fetch(`${base}/api/current-study`);
    const currentStudy = await currentStudyResponse.json();
    assert.equal(currentStudy.id, demo.id);
    assert.equal(
      currentStudy.progress.lastSentenceId,
      demo.segments[1].sentences[0].id
    );

    const wordResponse = await fetch(`${base}/api/dictionary/essential`);
    const word = await wordResponse.json();
    assert.equal(word.headword, "essential");
    assert.equal(word.cet6, true);

    const saveWordResponse = await fetch(
      `${base}/api/vocabulary/essential`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state: "learning",
          sentenceId: demo.segments[1].sentences[0].id,
          highlightColor: "blue"
        })
      }
    );
    assert.equal(saveWordResponse.status, 200);
    const savedWord = await saveWordResponse.json();
    assert.equal(savedWord.highlightColor, "blue");

    const highlightWordMeaningResponse = await fetch(
      `${base}/api/vocabulary/essential/meaning-highlight`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meaningHighlights: [
            { start: 0, end: 3 },
            { start: 5, end: 9 }
          ]
        })
      }
    );
    assert.equal(highlightWordMeaningResponse.status, 200);
    const highlightedWordMeaning = await highlightWordMeaningResponse.json();
    assert.equal(highlightedWordMeaning.meaningHighlighted, true);
    assert.deepEqual(highlightedWordMeaning.meaningHighlights, [
      { start: 0, end: 3 },
      { start: 5, end: 9 }
    ]);

    const vocabularyResponse = await fetch(`${base}/api/vocabulary`);
    const vocabulary = await vocabularyResponse.json();
    assert.equal(vocabulary.length, 1);
    assert.equal(vocabulary[0].source.passageId, demo.id);
    assert.equal(vocabulary[0].highlightColor, "blue");
    assert.equal(vocabulary[0].meaningHighlighted, true);
    assert.equal(vocabulary[0].meaningHighlights.length, 2);

    const saveManualWordResponse = await fetch(
      `${base}/api/manual-vocabulary/essential`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: "手动记录的提示" })
      }
    );
    assert.equal(saveManualWordResponse.status, 200);
    const savedManualWord = await saveManualWordResponse.json();
    assert.equal(savedManualWord.headword, "essential");
    assert.equal(savedManualWord.contextMeaning, "手动记录的提示");
    assert.equal(savedManualWord.collection, "manual");

    const highlightManualMeaningResponse = await fetch(
      `${base}/api/manual-vocabulary/essential/meaning-highlight`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meaningHighlights: [{ start: 0, end: 4 }]
        })
      }
    );
    assert.equal(highlightManualMeaningResponse.status, 200);
    const highlightedManualMeaning = await highlightManualMeaningResponse.json();
    assert.equal(highlightedManualMeaning.meaningHighlighted, true);
    assert.deepEqual(highlightedManualMeaning.meaningHighlights, [
      { start: 0, end: 4 }
    ]);

    const manualVocabularyResponse = await fetch(
      `${base}/api/manual-vocabulary`
    );
    assert.equal(manualVocabularyResponse.status, 200);
    const manualVocabulary = await manualVocabularyResponse.json();
    assert.equal(manualVocabulary.length, 1);
    assert.equal(manualVocabulary[0].source, null);
    assert.equal(manualVocabulary[0].folder.name, "Inbox");
    assert.equal(manualVocabulary[0].meaningHighlighted, true);
    assert.deepEqual(manualVocabulary[0].meaningHighlights, [
      { start: 0, end: 4 }
    ]);

    const createFolderResponse = await fetch(
      `${base}/api/manual-vocabulary-folders`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "CET-6 Review" })
      }
    );
    assert.equal(createFolderResponse.status, 201);
    const manualFolder = await createFolderResponse.json();
    assert.equal(manualFolder.name, "CET-6 Review");

    const renameFolderResponse = await fetch(
      `${base}/api/manual-vocabulary-folders/${manualFolder.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "CET-6 Focus" })
      }
    );
    assert.equal(renameFolderResponse.status, 200);
    const renamedManualFolder = await renameFolderResponse.json();
    assert.equal(renamedManualFolder.name, "CET-6 Focus");

    const protectInboxResponse = await fetch(
      `${base}/api/manual-vocabulary-folders/inbox`,
      { method: "DELETE" }
    );
    assert.equal(protectInboxResponse.status, 403);

    const moveManualWordResponse = await fetch(
      `${base}/api/manual-vocabulary/essential`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderId: manualFolder.id })
      }
    );
    assert.equal(moveManualWordResponse.status, 200);
    const movedManualWord = await moveManualWordResponse.json();
    assert.equal(movedManualWord.folder.id, manualFolder.id);
    assert.equal(movedManualWord.folder.name, "CET-6 Focus");
    assert.equal(movedManualWord.contextMeaning, "手动记录的提示");

    const recolorManualWordResponse = await fetch(
      `${base}/api/manual-vocabulary/essential/color`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ highlightColor: "mint" })
      }
    );
    assert.equal(recolorManualWordResponse.status, 200);
    const recoloredManualWord = await recolorManualWordResponse.json();
    assert.equal(recoloredManualWord.highlightColor, "mint");

    const learnManualWordResponse = await fetch(
      `${base}/api/manual-vocabulary/essential`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: "mastered" })
      }
    );
    assert.equal(learnManualWordResponse.status, 200);
    const learnedManualWord = await learnManualWordResponse.json();
    assert.equal(learnedManualWord.state, "mastered");
    assert.equal(learnedManualWord.contextMeaning, "手动记录的提示");
    assert.equal(learnedManualWord.meaningHighlighted, true);
    assert.equal(learnedManualWord.meaningHighlights.length, 1);

    const recolorWordResponse = await fetch(
      `${base}/api/vocabulary/essential/color`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ highlightColor: "peach" })
      }
    );
    assert.equal(recolorWordResponse.status, 200);
    const recoloredWord = await recolorWordResponse.json();
    assert.equal(recoloredWord.highlightColor, "peach");

    const invalidColorResponse = await fetch(
      `${base}/api/vocabulary/essential/color`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ highlightColor: "neon" })
      }
    );
    assert.equal(invalidColorResponse.status, 400);

    const renamedResponse = await fetch(
      `${base}/api/passages/${demo.id}/title`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Section B · Urban Bees" })
      }
    );
    assert.equal(renamedResponse.status, 200);
    const renamed = await renamedResponse.json();
    assert.equal(renamed.title, "Section B · Urban Bees");

    const groupedVocabularyResponse = await fetch(`${base}/api/vocabulary`);
    const groupedVocabulary = await groupedVocabularyResponse.json();
    assert.equal(
      groupedVocabulary[0].source.passageTitle,
      "Section B · Urban Bees"
    );

    const deleteWordResponse = await fetch(
      `${base}/api/vocabulary/essential`,
      { method: "DELETE" }
    );
    assert.equal(deleteWordResponse.status, 200);
    const deletedWord = await deleteWordResponse.json();
    assert.equal(deletedWord.highlightColor, "peach");
    assert.equal(
      deletedWord.source.sentenceId,
      demo.segments[1].sentences[0].id
    );
    const restoreWordResponse = await fetch(
      `${base}/api/vocabulary/essential/restore`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state: deletedWord.state,
          contextMeaning: deletedWord.contextMeaning,
          sentenceId: deletedWord.source.sentenceId,
          highlightColor: deletedWord.highlightColor,
          meaningHighlighted: deletedWord.meaningHighlighted,
          meaningHighlights: deletedWord.meaningHighlights,
          createdAt: deletedWord.createdAt,
          updatedAt: deletedWord.updatedAt
        })
      }
    );
    assert.equal(restoreWordResponse.status, 200);
    const restoredWord = await restoreWordResponse.json();
    assert.equal(restoredWord.highlightColor, "peach");
    assert.equal(restoredWord.meaningHighlighted, true);
    assert.deepEqual(
      restoredWord.meaningHighlights,
      deletedWord.meaningHighlights
    );
    assert.equal(restoredWord.source.passageTitle, "Section B · Urban Bees");
    assert.equal(restoredWord.createdAt, deletedWord.createdAt);
    assert.equal(restoredWord.updatedAt, deletedWord.updatedAt);

    const saveSecondDrillWordResponse = await fetch(
      `${base}/api/vocabulary/urban`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state: "learning",
          sentenceId: demo.segments[1].sentences[0].id,
          contextMeaning: "城市的"
        })
      }
    );
    assert.equal(saveSecondDrillWordResponse.status, 200);

    const drillFoldersResponse = await fetch(
      `${base}/api/word-drill/folders?collection=reading`
    );
    assert.equal(drillFoldersResponse.status, 200);
    const drillFolders = await drillFoldersResponse.json();
    const drillFolder = drillFolders.folders.find(
      (folder) => folder.id === demo.id
    );
    assert.ok(drillFolder);
    assert.equal(drillFolder.learningCount, 2);
    assert.equal(drillFolder.colorCounts.peach.learningCount, 1);
    assert.equal(drillFolder.colorCounts.yellow.learningCount, 1);

    const vocabularyOrderBeforeColorChange = (
      await (await fetch(`${base}/api/vocabulary`)).json()
    ).map((word) => word.headword);

    const changeDrillColorResponse = await fetch(
      `${base}/api/vocabulary/essential/color`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ highlightColor: "blue" })
      }
    );
    assert.equal(changeDrillColorResponse.status, 200);
    const vocabularyOrderAfterColorChange = (
      await (await fetch(`${base}/api/vocabulary`)).json()
    ).map((word) => word.headword);
    assert.deepEqual(
      vocabularyOrderAfterColorChange,
      vocabularyOrderBeforeColorChange
    );
    const refreshedDrillFoldersResponse = await fetch(
      `${base}/api/word-drill/folders?collection=reading`
    );
    assert.equal(refreshedDrillFoldersResponse.status, 200);
    assert.equal(
      (await refreshedDrillFoldersResponse.json()).folders.find(
        (folder) => folder.id === demo.id
      ).colorCounts.blue.learningCount,
      1
    );
    await fetch(`${base}/api/vocabulary/essential/color`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ highlightColor: "peach" })
    });

    const startDrillResponse = await fetch(`${base}/api/word-drill/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collection: "reading", folderId: demo.id })
    });
    assert.equal(startDrillResponse.status, 201);
    const startedDrill = await startDrillResponse.json();
    assert.equal(startedDrill.round, 1);
    assert.equal(startedDrill.words.length, 2);
    assert.equal(startedDrill.colorFilter, "all");

    const renameDuringDrillResponse = await fetch(
      `${base}/api/passages/${demo.id}/title`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Urban Bees · Revised" })
      }
    );
    assert.equal(renameDuringDrillResponse.status, 200);
    const refreshedDrillResponse = await fetch(
      `${base}/api/word-drill/session`
    );
    assert.equal(refreshedDrillResponse.status, 200);
    const refreshedDrill = await refreshedDrillResponse.json();
    assert.equal(refreshedDrill.folderTitle, "Urban Bees · Revised");

    const worksheetResponse = await fetch(
      `${base}/api/word-drill/session/worksheet`
    );
    assert.equal(worksheetResponse.status, 200);
    assert.equal(
      worksheetResponse.headers.get("content-type"),
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    assert.match(
      worksheetResponse.headers.get("content-disposition") || "",
      /Urban%20Bees%20%C2%B7%20Revised%20Word%20Drill\.docx/
    );
    assert.equal(
      worksheetResponse.headers.get("x-worksheet-word-count"),
      "2"
    );
    const worksheetBytes = new Uint8Array(
      await worksheetResponse.arrayBuffer()
    );
    assert.ok(worksheetBytes.length > 5000);
    assert.deepEqual([...worksheetBytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);

    const saveDrillAnswersResponse = await fetch(
      `${base}/api/word-drill/session`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers: { essential: "essential", urban: "urben" },
          corrections: { urban: "urban" },
          elapsedSeconds: 42
        })
      }
    );
    assert.equal(saveDrillAnswersResponse.status, 200);

    const submitDrillResponse = await fetch(
      `${base}/api/word-drill/session/submit`,
      { method: "POST" }
    );
    assert.equal(submitDrillResponse.status, 200);
    const submittedDrill = await submitDrillResponse.json();
    assert.equal(submittedDrill.phase, "review");
    assert.equal(submittedDrill.correctCount, 1);
    assert.equal(submittedDrill.errorCount, 1);
    assert.equal(submittedDrill.corrections.urban, "urban");
    assert.equal(submittedDrill.elapsedSeconds, 42);
    assert.equal(
      submittedDrill.results.find((result) => result.headword === "urban")
        .correct,
      false
    );

    const masterCorrectResponse = await fetch(
      `${base}/api/word-drill/session/master-correct`,
      { method: "POST" }
    );
    assert.equal(masterCorrectResponse.status, 200);
    const masteredDrill = await masterCorrectResponse.json();
    assert.equal(
      masteredDrill.words.find((word) => word.headword === "essential").state,
      "mastered"
    );

    const returnToLearningResponse = await fetch(
      `${base}/api/word-drill/session/words/essential`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: "learning" })
      }
    );
    assert.equal(returnToLearningResponse.status, 200);
    const returnedDrill = await returnToLearningResponse.json();
    assert.equal(
      returnedDrill.words.find((word) => word.headword === "essential").state,
      "learning"
    );

    const nextDrillRoundResponse = await fetch(
      `${base}/api/word-drill/session/next-round`,
      { method: "POST" }
    );
    assert.equal(nextDrillRoundResponse.status, 200);
    const nextDrillRound = await nextDrillRoundResponse.json();
    assert.equal(nextDrillRound.round, 2);
    assert.deepEqual(
      nextDrillRound.words.map((word) => word.headword),
      ["urban"]
    );

    await fetch(`${base}/api/word-drill/session`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: { urban: "urban" } })
    });
    const completeDrillResponse = await fetch(
      `${base}/api/word-drill/session/submit`,
      { method: "POST" }
    );
    assert.equal(completeDrillResponse.status, 200);
    const completeDrill = await completeDrillResponse.json();
    assert.equal(completeDrill.phase, "complete");
    assert.equal(completeDrill.errorCount, 0);

    const persistedDrillResponse = await fetch(
      `${base}/api/word-drill/session`
    );
    const persistedDrill = await persistedDrillResponse.json();
    assert.equal(persistedDrill.round, 2);
    assert.equal(persistedDrill.phase, "complete");

    const colorDrillResponse = await fetch(`${base}/api/word-drill/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collection: "reading",
        folderId: demo.id,
        colorFilter: "peach"
      })
    });
    assert.equal(colorDrillResponse.status, 201);
    const colorDrill = await colorDrillResponse.json();
    assert.equal(colorDrill.colorFilter, "peach");
    assert.deepEqual(
      colorDrill.words.map((word) => word.headword),
      ["essential"]
    );
    const fullFolderWorksheetResponse = await fetch(
      `${base}/api/word-drill/session/worksheet`
    );
    assert.equal(fullFolderWorksheetResponse.status, 200);
    assert.equal(
      fullFolderWorksheetResponse.headers.get("x-worksheet-word-count"),
      "2"
    );

    const imageBuffer = await sharp({
      create: {
        width: 600,
        height: 800,
        channels: 3,
        background: "#ffffff"
      }
    })
      .jpeg()
      .toBuffer();
    const form = new FormData();
    form.append("title", "My listening title");
    form.append(
      "images",
      new Blob([imageBuffer], { type: "image/jpeg" }),
      "listening-page.jpg"
    );
    const importResponse = await fetch(`${base}/api/passages/import`, {
      method: "POST",
      body: form
    });
    assert.equal(importResponse.status, 400);
    const importResult = await importResponse.json();
    assert.equal(importResult.code, "CONFIG_REQUIRED");
    assert.equal(importResult.passage.images.length, 1);
    assert.equal(importResult.passage.status, "failed");
    assert.equal(importResult.passage.title, "My listening title");

    const modelServer = createServer((request, response) => {
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        assert.ok(body.includes("messages"));
        const payload = JSON.parse(body);
        const imageParts = payload.messages.flatMap((message) =>
          Array.isArray(message.content)
            ? message.content.filter((part) => part.type === "image_url")
            : []
        );
        if (
          imageParts.some((image) => image.min_pixels < 65536) ||
          (payload.model === "qwen3.7-plus" && payload.enable_thinking !== false)
        ) {
          response.writeHead(400, { "content-type": "application/json" });
          response.end(JSON.stringify({
            error: { message: "Image parameters or thinking mode are incompatible" }
          }));
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    title: "AI Generated Title",
                    sourceType: "prose",
                    segments: [
                      {
                        type: "paragraph",
                        speaker: "",
                        text: "A complete extracted sentence.",
                        sentences: [
                          {
                            english: "A complete extracted sentence.",
                            chinese: "",
                            uncertain: false
                          }
                        ]
                      }
                    ]
                  })
                }
              }
            ],
            usage: { prompt_tokens: 1, completion_tokens: 1 }
          })
        );
      });
    });

    await new Promise((resolve) =>
      modelServer.listen(0, "127.0.0.1", resolve)
    );
    try {
      const modelAddress = modelServer.address();
      const modelBase = `http://127.0.0.1:${modelAddress.port}`;
      const settingsResponse = await fetch(`${base}/api/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: "test-key",
          apiHost: modelBase,
          visionModel: "qwen3.7-plus"
        })
      });
      assert.equal(settingsResponse.status, 200);

      const successfulForm = new FormData();
      successfulForm.append("title", "My listening title");
      successfulForm.append(
        "images",
        new Blob([imageBuffer], { type: "image/jpeg" }),
        "listening-page.jpg"
      );
      const successfulImportResponse = await fetch(
        `${base}/api/passages/import`,
        {
          method: "POST",
          body: successfulForm
        }
      );
      assert.equal(successfulImportResponse.status, 201);
      const importedPassage = await successfulImportResponse.json();
      assert.equal(importedPassage.title, "My listening title");

      const storedPassageResponse = await fetch(
        `${base}/api/passages/${importedPassage.id}`
      );
      assert.equal(storedPassageResponse.status, 200);
      const storedPassage = await storedPassageResponse.json();
      assert.equal(storedPassage.title, "My listening title");

      const deleteSourcePassageResponse = await fetch(
        `${base}/api/passages/${demo.id}`,
        { method: "DELETE" }
      );
      assert.equal(deleteSourcePassageResponse.status, 204);
      const vocabularyAfterPassageDeleteResponse = await fetch(
        `${base}/api/vocabulary`
      );
      assert.equal(vocabularyAfterPassageDeleteResponse.status, 200);
      const vocabularyAfterPassageDelete =
        await vocabularyAfterPassageDeleteResponse.json();
      assert.equal(vocabularyAfterPassageDelete.length, 0);

      const manualWordsAfterPassageDeleteResponse = await fetch(
        `${base}/api/manual-vocabulary`
      );
      const manualWordsAfterPassageDelete =
        await manualWordsAfterPassageDeleteResponse.json();
      assert.equal(manualWordsAfterPassageDelete.length, 1);

      const deleteManualFolderResponse = await fetch(
        `${base}/api/manual-vocabulary-folders/${manualFolder.id}`,
        { method: "DELETE" }
      );
      assert.equal(deleteManualFolderResponse.status, 200);
      const deletedManualFolder = await deleteManualFolderResponse.json();
      assert.equal(deletedManualFolder.folder.name, "CET-6 Focus");
      assert.equal(deletedManualFolder.deletedWordCount, 1);
      const emptyManualVocabularyResponse = await fetch(
        `${base}/api/manual-vocabulary`
      );
      assert.deepEqual(await emptyManualVocabularyResponse.json(), []);
      const foldersAfterDeleteResponse = await fetch(
        `${base}/api/manual-vocabulary-folders`
      );
      const foldersAfterDelete = await foldersAfterDeleteResponse.json();
      assert.deepEqual(
        foldersAfterDelete.map((folder) => folder.id),
        ["inbox"]
      );
    } finally {
      await new Promise((resolve, reject) =>
        modelServer.close((error) => (error ? reject(error) : resolve()))
      );
    }
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
});
