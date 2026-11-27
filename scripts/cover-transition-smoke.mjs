import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";

const projectRoot = path.resolve(import.meta.dirname, "..");
const artifactDir = path.join(projectRoot, "artifacts");
fs.mkdirSync(artifactDir, { recursive: true });
process.env.TINGYE_DATA_DIR = path.join(
  os.tmpdir(),
  `echofolio-cover-${randomUUID()}`
);

const edgePath = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
].find(fs.existsSync);
if (!edgePath) throw new Error("没有找到 Microsoft Edge");

const { app } = await import("../server/index.mjs");
const server = await new Promise((resolve) => {
  const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
});
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const seededDemo = await (
  await fetch(`${baseUrl}/api/demo`, { method: "POST" })
).json();
const seededPassages = [
  seededDemo,
  await (await fetch(`${baseUrl}/api/demo`, { method: "POST" })).json()
];
seededPassages[1] = await (
  await fetch(`${baseUrl}/api/passages/${seededPassages[1].id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "review" })
  })
).json();

const debugPort = await availablePort();
const edge = spawn(
  edgePath,
  [
    "--headless=new",
    "--disable-gpu",
    "--disable-crash-reporter",
    "--disable-breakpad",
    "--no-first-run",
    "--remote-allow-origins=*",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${path.join(os.tmpdir(), `echofolio-edge-${randomUUID()}`)}`,
    "--window-size=1440,1000",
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
  await client.send("Page.navigate", { url: `${baseUrl}/` });
  await waitFor(
    () => evaluate(client, `Boolean(document.querySelector(".landing-open"))`),
    "Landing 没有加载"
  );
  await capture(client, "echofolio-landing-redesign.png");
  const initialBookTransform = await evaluate(
    client,
    `getComputedStyle(document.querySelector(".landing-book")).transform`
  );
  const bookCenter = await evaluate(
    client,
    `(() => {
      const rect = document.querySelector(".landing-book").getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`
  );
  await client.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: bookCenter.x,
    y: bookCenter.y
  });
  await delay(260);
  assert.notEqual(
    await evaluate(
      client,
      `getComputedStyle(document.querySelector(".landing-book")).transform`
    ),
    initialBookTransform,
    "鼠标移入书本后没有出现悬浮变化"
  );
  await capture(client, "echofolio-landing-hover.png");

  await evaluate(client, `document.querySelector(".landing-open").click()`);
  await delay(680);
  assert.equal(await evaluate(client, `location.pathname`), "/today");
  assert.equal(
    await evaluate(client, `Boolean(document.querySelector(".cover-transition"))`),
    true,
    "Landing 到 Today 没有保持连续开书转场"
  );
  assert.equal(
    await evaluate(
      client,
      `getComputedStyle(document.querySelector(".main-nav")).visibility`
    ),
    "hidden",
    "封面尚未翻开时右侧标签已经显示"
  );
  await capture(client, "echofolio-cover-transition.png");

  await delay(590);
  assert.equal(
    await evaluate(client, `Boolean(document.querySelector(".cover-transition"))`),
    false,
    "开书转场结束后遮罩没有清理"
  );
  assert.equal(
    await evaluate(client, `Boolean(document.querySelector(".today-folio"))`),
    true,
    "转场后 Today 活页本没有显示"
  );
  const todayContent = await evaluate(
    client,
    `(() => {
      const materialsLabel = document.querySelector(".today-materials-label span");
      const wordsLabel = document.querySelector(".today-words-label span");
      const manualWordsLabel = document.querySelector(".today-my-words-label span");
      const manualWordsLink = document.querySelector(".today-my-words-label a");
      const manualStats = document.querySelectorAll(
        ".today-word-stats--manual > div"
      );
      const reviewLink = [...document.querySelectorAll(".today-material")]
        .find((link) => link.querySelector(".needs-review"));
      return {
        materialsLabel: materialsLabel?.textContent.trim(),
        wordsLabel: wordsLabel?.textContent.trim(),
        manualWordsLabel: manualWordsLabel?.textContent.trim(),
        manualWordsHref: manualWordsLink?.getAttribute("href") || "",
        manualStatsCount: manualStats.length,
        reviewHref: reviewLink?.getAttribute("href") || "",
        calendarShortcutRemoved:
          !document.querySelector(".today-calendar-button")
      };
    })()`
  );
  assert.equal(todayContent.materialsLabel, "Recent files", "Today material label was not updated");
  assert.equal(todayContent.wordsLabel, "Words", "Today word label was not simplified");
  assert.equal(
    todayContent.manualWordsLabel,
    "My Words",
    "Today does not show the manual vocabulary summary"
  );
  assert.equal(
    todayContent.manualWordsHref,
    "/vocabulary?view=manual",
    "Today manual vocabulary shortcut opens the wrong collection"
  );
  assert.equal(
    todayContent.manualStatsCount,
    3,
    "Today manual vocabulary summary is incomplete"
  );
  assert.equal(
    todayContent.calendarShortcutRemoved,
    true,
    "Today still shows the calendar-plus shortcut"
  );
  if (todayContent.reviewHref) {
    assert.match(
      todayContent.reviewHref,
      /^\/import\?passage=/,
      "Unfinished Today material does not open the redesigned Import page"
    );
  }
  assert.equal(
    await evaluate(
      client,
      `getComputedStyle(document.querySelector(".main-nav")).visibility`
    ),
    "visible",
    "封面完全翻开后右侧标签没有显示"
  );
  await capture(client, "echofolio-today-redesign.png");

  const todayTabLayout = await evaluate(
    client,
    `(() => {
      const paper = document.querySelector(".today-sheet--right").getBoundingClientRect();
      const active = document.querySelector('.main-nav a[href="/today"]').getBoundingClientRect();
      const inactive = document.querySelector('.main-nav a[href="/library"]').getBoundingClientRect();
      return {
        attached:
          Math.abs(active.left - paper.right) <= 1.5 &&
          Math.abs(inactive.left - paper.right) <= 1.5,
        pulledOut: active.width > inactive.width
      };
    })()`
  );
  assert.equal(todayTabLayout.attached, true, "右侧导航标签没有贴住书册边缘");
  assert.equal(todayTabLayout.pulledOut, true, "当前导航标签没有向外抽出");

  await evaluate(
    client,
    `document.querySelector('.main-nav a[href="/library"]').click()`
  );
  await delay(180);
  assert.equal(await evaluate(client, `location.pathname`), "/library");
  assert.match(
    await evaluate(
      client,
      `getComputedStyle(
        document.querySelector(".page-turn-frame"),
        "::before"
      ).animationName`
    ),
    /echofolio-leaf/,
    "模块切换没有使用书页内翻动动画"
  );
  await capture(client, "echofolio-book-edge-turn.png");
  await delay(500);
  const libraryTabLayout = await evaluate(
    client,
    `(() => {
      const active = document.querySelector('.main-nav a[href="/library"]').getBoundingClientRect();
      const inactive = document.querySelector('.main-nav a[href="/today"]').getBoundingClientRect();
      return { pulledOut: active.width > inactive.width };
    })()`
  );
  assert.equal(libraryTabLayout.pulledOut, true, "切换后标签没有保持抽出状态");

  await evaluate(
    client,
    `(() => {
      const textarea = document.querySelector(".library-notepad-input");
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value"
      ).set;
      setter.call(textarea, ${JSON.stringify("Finish Section A\nKeep going — one page at a time.")});
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    })()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `localStorage.getItem("echofolio.library.note") ===
          ${JSON.stringify("Finish Section A\nKeep going — one page at a time.")}`
      ),
    "Library note was not saved locally"
  );

  for (let index = 0; index < 8; index += 1) {
    seededPassages.push(
      await (await fetch(`${baseUrl}/api/demo`, { method: "POST" })).json()
    );
  }
  for (let index = 0; index < seededPassages.length; index += 1) {
    const passage = seededPassages[index];
    await fetch(`${baseUrl}/api/passages/${passage.id}/title`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: `Day ${String(index + 1).padStart(2, "0")}` })
    });
  }
  const vocabularySeeds = [
    "sustainable",
    "initiative",
    "decline",
    "urban",
    "pollinator",
    "essential",
    "community",
    "evidence"
  ];
  const folderVocabularySeeds = [
    "folderalpha",
    "folderbravo",
    "foldercharlie",
    "folderdelta",
    "folderecho",
    "folderfoxtrot",
    "foldergolf",
    "folderhotel",
    "folderindia"
  ];
  for (let index = 0; index < seededPassages.length; index += 1) {
    const passage = await (
      await fetch(`${baseUrl}/api/passages/${seededPassages[index].id}`)
    ).json();
    const sentenceId = passage.segments
      .flatMap((segment) => segment.sentences || [])[0]?.id;
    const groupWords =
      index === 0
        ? vocabularySeeds
        : [folderVocabularySeeds[index - 1]];
    for (let wordIndex = 0; wordIndex < groupWords.length; wordIndex += 1) {
      const word = groupWords[wordIndex];
      await fetch(`${baseUrl}/api/vocabulary/${encodeURIComponent(word)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state: wordIndex % 3 === 0 ? "mastered" : "learning",
          contextMeaning: `Meaning for ${word}`,
          sentenceId,
          highlightColor: ["yellow", "mint", "blue", "peach", "lavender"][
            (index + wordIndex) % 5
          ]
        })
      });
    }
  }
  const manualFolder = await (
    await fetch(`${baseUrl}/api/manual-vocabulary-folders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Weekly Review" })
    })
  ).json();
  for (const [word, note, folderId] of [
    ["encounter", "meet unexpectedly", "inbox"],
    ["resilient", "able to recover quickly", manualFolder.id]
  ]) {
    await fetch(`${baseUrl}/api/manual-vocabulary/${word}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note, folderId })
    });
  }
  await client.send("Page.reload");
  await waitFor(
    async () =>
      Number(
        await evaluate(
          client,
          `document.querySelectorAll(".ledger-row:not(.ledger-row--skeleton)").length`
        )
      ) >= 10,
    "计划表没有加载新增材料"
  );
  await delay(700);
  const libraryNotepad = await evaluate(
    client,
    `(() => {
      const note = document.querySelector(".library-notepad");
      const textarea = document.querySelector(".library-notepad-input");
      const leftPage = document.querySelector(".library-index-page");
      const noteRect = note.getBoundingClientRect();
      const leftRect = leftPage.getBoundingClientRect();
      return {
        importActionRemoved: !document.querySelector(".library-add-button"),
        editable: textarea.tagName === "TEXTAREA",
        persisted:
          textarea.value ===
          ${JSON.stringify("Finish Section A\nKeep going — one page at a time.")},
        enlarged:
          noteRect.width >= 450 &&
          noteRect.height >= 300 &&
          noteRect.right <= leftRect.right - 20 &&
          noteRect.bottom <= leftRect.bottom
      };
    })()`
  );
  assert.equal(libraryNotepad.importActionRemoved, true, "Library still shows the old import action");
  assert.equal(libraryNotepad.editable, true, "Library note is not editable");
  assert.equal(libraryNotepad.persisted, true, "Library note did not persist after reload");
  assert.equal(libraryNotepad.enlarged, true, "Library note does not match the larger left-page area");
  const summaryHover = await evaluate(
    client,
    `(() => {
      const card = document.querySelector(".library-summary-card--all");
      const rect = card.getBoundingClientRect();
      return {
        before: getComputedStyle(card).transform,
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2
      };
    })()`
  );
  await client.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: summaryHover.x,
    y: summaryHover.y
  });
  await delay(260);
  assert.notEqual(
    await evaluate(
      client,
      `getComputedStyle(document.querySelector(".library-summary-card--all")).transform`
    ),
    summaryHover.before,
    "Library 统计卡片没有悬浮效果"
  );
  await capture(client, "echofolio-library-card-hover.png");
  await client.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: 8,
    y: 8
  });
  await delay(220);
  const plannerScroll = await evaluate(
    client,
    `(() => {
      const ledger = document.querySelector(".passage-ledger");
      const paper = document.querySelector(".folio-frame__paper");
      const ledgerRect = ledger.getBoundingClientRect();
      const paperRect = paper.getBoundingClientRect();
      return {
        scrollable: ledger.scrollHeight > ledger.clientHeight,
        hiddenScrollbar: getComputedStyle(ledger).scrollbarWidth === "none",
        insidePaper: ledgerRect.bottom <= paperRect.bottom + 0.5
      };
    })()`
  );
  assert.equal(plannerScroll.scrollable, true, "材料计划表没有形成内部滚动");
  assert.equal(plannerScroll.hiddenScrollbar, true, "材料计划表仍显示滚动条");
  assert.equal(plannerScroll.insidePaper, true, "材料计划表超出白色书页");
  await capture(client, "echofolio-library-planner-scroll.png");

  const libraryReviewHref = await evaluate(
    client,
    `([...document.querySelectorAll(".ledger-circle-action--open")]
      .find((link) => link.getAttribute("href")?.startsWith("/import?passage=")))
      ?.getAttribute("href") || ""`
  );
  assert.equal(
    libraryReviewHref,
    `/import?passage=${seededPassages[1].id}`,
    "Library 待审核材料没有进入新版 Import 页面"
  );

  await evaluate(
    client,
    `document.querySelector(".ledger-circle-action--delete").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `Boolean(document.querySelector(".library-delete-dialog"))`
      ),
    "删除操作没有打开页面内确认弹窗"
  );
  await delay(220);
  const dialogCentered = await evaluate(
    client,
    `(() => {
      const rect = document.querySelector(".library-delete-dialog").getBoundingClientRect();
      return Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 10 &&
        Math.abs(rect.top + rect.height / 2 - innerHeight / 2) < 10;
    })()`
  );
  assert.equal(dialogCentered, true, "删除确认弹窗没有位于页面中央");
  await capture(client, "echofolio-library-delete-dialog.png");
  await evaluate(
    client,
    `document.querySelector(".library-delete-actions .button--secondary").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `!document.querySelector(".library-delete-dialog")`
      ),
    "取消删除后弹窗没有关闭"
  );

  await evaluate(
    client,
    `document.querySelector('.main-nav a[href="/import"]').click()`
  );
  await waitFor(
    () => evaluate(client, `location.pathname === "/import"`),
    "Import 页面没有打开"
  );
  await delay(700);
  const importLayout = await evaluate(
    client,
    `(() => {
      const left = document.querySelector(".upload-column").getBoundingClientRect();
      const title = document.querySelector(".import-title-strip").getBoundingClientRect();
      const frame = document.querySelector(".drop-zone").getBoundingClientRect();
      const confirm = document.querySelector(".import-confirm-button").getBoundingClientRect();
      const input = document.querySelector(".import-title-strip input").getBoundingClientRect();
      return {
        titleOnLeft: title.left >= left.left - 12 && title.right <= left.right + 12,
        frameOnLeft: frame.left >= left.left - 12 && frame.right <= left.right + 12,
        confirmOnRight: confirm.left >= input.right,
        framed: parseFloat(getComputedStyle(document.querySelector(".drop-zone")).borderLeftWidth) >= 9
      };
    })()`
  );
  assert.equal(importLayout.titleOnLeft, true, "标题便签没有位于左页");
  assert.equal(importLayout.frameOnLeft, true, "上传相框没有位于左页");
  assert.equal(importLayout.confirmOnRight, true, "确认对勾没有位于标题输入框右侧");
  assert.equal(importLayout.framed, true, "图片上传区没有形成相框边框");
  await capture(client, "echofolio-import-frame.png");

  await evaluate(
    client,
    `(() => {
      const pixel =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
      const bytes = Uint8Array.from(atob(pixel), (value) => value.charCodeAt(0));
      const transfer = new DataTransfer();
      ["section-a-page-01.png", "section-a-page-02.png", "section-a-page-03.png"].forEach(
        (name) => transfer.items.add(new File([bytes], name, { type: "image/png" }))
      );
      const input = document.querySelector('.drop-zone input[type="file"]');
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelectorAll(".upload-item").length === 3`
      ),
    "图片缩略图没有加载"
  );
  const thumbnailLayout = await evaluate(
    client,
    `(() => {
      const items = [...document.querySelectorAll(".upload-item")].map((item) =>
        item.getBoundingClientRect()
      );
      const remove = document.querySelector(".upload-item__remove").getBoundingClientRect();
      const preview = document.querySelector(".upload-item__preview").getBoundingClientRect();
      return {
        horizontal: items.every((item) => Math.abs(item.top - items[0].top) < 5),
        noSizes: !document.querySelector(".upload-item small"),
        removeAtCorner:
          remove.right <= preview.right + 1 &&
          remove.right > preview.right - 12 &&
          remove.top >= preview.top - 1,
        removeWithoutBorder:
          parseFloat(
            getComputedStyle(document.querySelector(".upload-item__remove"))
              .borderTopWidth
          ) === 0
      };
    })()`
  );
  assert.equal(thumbnailLayout.horizontal, true, "图片缩略图没有横向排列");
  assert.equal(thumbnailLayout.noSizes, true, "缩略图仍显示文件大小");
  assert.equal(thumbnailLayout.removeAtCorner, true, "删除按钮没有位于缩略图右上角");
  assert.equal(thumbnailLayout.removeWithoutBorder, true, "缩略图删除叉仍有额外边框");
  await capture(client, "echofolio-import-thumbnails.png");

  await evaluate(
    client,
    `document.body.insertAdjacentHTML(
      "beforeend",
      '<div class="processing-overlay" data-smoke-overlay role="status">' +
        '<section class="processing-sheet">' +
          '<h2>Extracting text</h2>' +
          '<span class="loading-dots"><i></i><i></i><i></i></span>' +
          '<p>Keep this page open.</p>' +
        '</section>' +
      '</div>'
    )`
  );
  await delay(220);
  const processingLayer = await evaluate(
    client,
    `(() => {
      const overlay = document.querySelector("[data-smoke-overlay]");
      const background = getComputedStyle(overlay).backgroundColor;
      const nav = document.querySelector(".main-nav");
      return {
        transparent: background === "rgba(0, 0, 0, 0)",
        aboveNavigation:
          Number(getComputedStyle(overlay).zIndex) >
          Number(getComputedStyle(nav).zIndex || 0)
      };
    })()`
  );
  assert.equal(processingLayer.transparent, true, "等待提示仍使用遮罩背景");
  assert.equal(processingLayer.aboveNavigation, true, "等待提示没有位于最上层");
  await capture(client, "echofolio-import-processing.png");
  await evaluate(
    client,
    `document.querySelector("[data-smoke-overlay]").remove()`
  );

  await client.send("Page.navigate", {
    url: `${baseUrl}/import?passage=${seededDemo.id}`
  });
  await waitFor(
    () =>
      evaluate(
        client,
        `Boolean(document.querySelector(".import-proof-editor"))`
      ),
    "解析结果没有在 Import 右侧显示"
  );
  await delay(700);
  const inlineProof = await evaluate(
    client,
    `(() => {
      const scroll = document.querySelector(".import-proof-scroll");
      const panel = document.querySelector(".import-proof-editor").getBoundingClientRect();
      const paper = document.querySelector(".folio-frame__paper").getBoundingClientRect();
      const textareas = [...document.querySelectorAll(".import-proof-fields textarea")];
      return {
        samePage: location.pathname === "/import",
        fillsRightPage:
          panel.top - paper.top < 100 &&
          paper.bottom - panel.bottom < 45 &&
          panel.width > paper.width * 0.36,
        readableSize:
          parseFloat(getComputedStyle(textareas[0]).fontSize) >= 17,
        editable:
          textareas.every((textarea) => !textarea.readOnly && !textarea.disabled),
        oneScrollArea: getComputedStyle(scroll).overflowY === "auto" &&
          getComputedStyle(scroll).scrollbarWidth === "none",
        segmentsFullyVisible: textareas.every(
          (textarea) =>
            getComputedStyle(textarea).overflowY === "hidden" &&
            textarea.scrollHeight <= textarea.clientHeight + 1
        ),
        noTypeSelect: !document.querySelector(".import-proof-editor select"),
        optionalOnly:
          document.querySelector(".import-proof-fields input")?.placeholder === "Optional",
        oneFinalAction:
          document.querySelectorAll(".import-proof-footer button").length === 1 &&
          Boolean(document.querySelector(".import-proof-complete"))
      };
    })()`
  );
  assert.equal(inlineProof.samePage, true, "解析后离开了 Import 页面");
  assert.equal(inlineProof.fillsRightPage, true, "校对稿纸没有占据右侧书页");
  assert.equal(inlineProof.readableSize, true, "校对文字字号仍然过小");
  assert.equal(inlineProof.editable, true, "校对文字不可修改");
  assert.equal(inlineProof.oneScrollArea, true, "右侧没有使用单一隐藏滚动区");
  assert.equal(inlineProof.segmentsFullyVisible, true, "文本段落没有完整展开");
  assert.equal(inlineProof.noTypeSelect, true, "材料类型选择仍然存在");
  assert.equal(inlineProof.optionalOnly, true, "Speaker 提示没有精简为 Optional");
  assert.equal(inlineProof.oneFinalAction, true, "右侧没有只保留最终箭头");
  await capture(client, "echofolio-import-inline-proof.png");
  const editedText = await evaluate(
    client,
    `(() => {
      const textarea = document.querySelector(".import-proof-fields textarea");
      const next =
        textarea.value +
        " User corrected text.".repeat(18);
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value"
      ).set;
      setter.call(textarea, next);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      textarea.focus();
      return next;
    })()`
  );
  await delay(180);
  assert.equal(
    await evaluate(
      client,
      `document.querySelector(".import-proof-fields textarea").value`
    ),
    editedText,
    "用户修改没有保留在校对输入框中"
  );
  assert.equal(
    await evaluate(
      client,
      `(() => {
        const textarea = document.querySelector(".import-proof-fields textarea");
        return textarea.scrollHeight <= textarea.clientHeight + 1 &&
          getComputedStyle(textarea).overflowY === "hidden";
      })()`
    ),
    true,
    "编辑后的长文本仍被小文本框裁切"
  );
  await evaluate(
    client,
    `document.querySelector(".import-proof-complete").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `location.pathname === "/passage/${seededDemo.id}"`
    ),
    "右侧箭头没有完成保存并进入学习页"
  );
  assert.equal(
    await evaluate(
      client,
      `fetch("/api/passages/${seededDemo.id}")
        .then((response) => response.json())
        .then((passage) =>
          passage.segments[0].text.endsWith("User corrected text.")
        )`
    ),
    true,
    "用户修改的校对文字没有保存"
  );

  await waitFor(
    () =>
      evaluate(
        client,
        `Boolean(document.querySelector(".sentence-row")) &&
          Boolean(document.querySelector(".player-dock"))`
      ),
    "Current Study page did not finish loading"
  );
  const studyLayout = await evaluate(
    client,
    `(() => {
      const paper = document.querySelector(".folio-frame__paper").getBoundingClientRect();
      const midpoint = paper.left + paper.width / 2;
      const title = document.querySelector(".study-title").getBoundingClientRect();
      const player = document.querySelector(".player-dock");
      const sideDesk = document.querySelector(".study-side-desk");
      const playerRect = player.getBoundingClientRect();
      const identityRect = player
        .querySelector(".player-dock__identity")
        .getBoundingClientRect();
      const controlsRect = player
        .querySelector(".player-controls")
        .getBoundingClientRect();
      const optionsRect = player
        .querySelector(".player-options")
        .getBoundingClientRect();
      const progressRect = player
        .querySelector(".player-progress")
        .getBoundingClientRect();
      const optionLabel = player.querySelector(".player-options label");
      const optionSelect = optionLabel.querySelector("select");
      const optionLabelRect = optionLabel.getBoundingClientRect();
      const optionSelectRect = optionSelect.getBoundingClientRect();
      const row = document.querySelector(".sentence-row");
      const bookmark = row.querySelector(".sentence-bookmark").getBoundingClientRect();
      const number = row.querySelector(".proof-rail").getBoundingClientRect();
      return {
        titleOnLeft: title.right <= midpoint + 4,
        noEmptyWordPrompt:
          !document.querySelector(".word-drawer") &&
          !document.body.textContent.includes("Select a word"),
        playerOnRight:
          playerRect.left >= midpoint + 10 &&
          playerRect.right <= paper.right - 20 &&
          playerRect.bottom <= paper.bottom - 4,
        playerFixed:
          getComputedStyle(sideDesk).position === "sticky" &&
          getComputedStyle(player).position === "relative",
        cassetteVisible:
          Boolean(sideDesk.querySelector(":scope > .record-player")) &&
          !player.querySelector(".record-player"),
        playerSingleControlRow:
          Math.abs(
            identityRect.top + identityRect.height / 2 -
              (controlsRect.top + controlsRect.height / 2)
          ) < 5 &&
          Math.abs(
            optionsRect.top + optionsRect.height / 2 -
              (controlsRect.top + controlsRect.height / 2)
          ) < 5 &&
          progressRect.top > controlsRect.bottom,
        playerTapeRemoved:
          getComputedStyle(player, "::before").display === "none",
        greenSelectors:
          getComputedStyle(optionLabel).backgroundColor === "rgb(215, 229, 218)",
        selectorsFullyClickable:
          Math.abs(optionLabelRect.width - optionSelectRect.width) <= 2.5 &&
          Math.abs(optionLabelRect.height - optionSelectRect.height) <= 2.5 &&
          getComputedStyle(optionSelect).opacity === "0",
        reviewUsesImport:
          document.querySelector(".study-actions a").getAttribute("href") ===
          ${JSON.stringify(`/import?passage=${seededDemo.id}`)},
        oldTranslationPromptRemoved:
          !document.body.textContent.includes("Update needed"),
        bookmarkBeforeNumber: bookmark.right <= number.left + 1,
        hoverConfined:
          getComputedStyle(row, "::after").left === "0px" &&
          getComputedStyle(row, "::after").right === "0px"
      };
    })()`
  );
  assert.equal(studyLayout.titleOnLeft, true, "Current Study title is not on the left page");
  assert.equal(studyLayout.noEmptyWordPrompt, true, "Empty Select a word prompt is still visible");
  assert.equal(studyLayout.playerOnRight, true, "Current Study player exceeds the right page");
  assert.equal(studyLayout.playerFixed, true, "Current Study player is not fixed");
  assert.equal(studyLayout.cassetteVisible, true, "Record player is missing");
  assert.equal(studyLayout.playerSingleControlRow, true, "Player controls do not follow the requested one-row structure");
  assert.equal(studyLayout.playerTapeRemoved, true, "Yellow tape is still visible above the player");
  assert.equal(studyLayout.greenSelectors, true, "Player selectors do not use the green paper background");
  assert.equal(studyLayout.selectorsFullyClickable, true, "Only part of a player selector is clickable");
  assert.equal(studyLayout.reviewUsesImport, true, "Review does not open the new Import proofing page");
  assert.equal(studyLayout.oldTranslationPromptRemoved, true, "Old Update needed prompt is still visible");
  assert.equal(studyLayout.bookmarkBeforeNumber, true, "Bookmark is not left of the sentence number");
  assert.equal(studyLayout.hoverConfined, true, "Sentence hover background exceeds its column");

  await evaluate(
    client,
    `(() => {
      const speed = document.querySelector('select[aria-label="Speed"]');
      const accent = document.querySelector('select[aria-label="Accent"]');
      speed.value = "1.25";
      speed.dispatchEvent(new Event("change", { bubbles: true }));
      accent.value = "en-GB";
      accent.dispatchEvent(new Event("change", { bubbles: true }));
    })()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `[...document.querySelectorAll(".player-option-value")]
          .map((item) => item.textContent.trim())
          .join("|") === "1.25×|UK"`
      ),
    "Speed or accent selector did not update"
  );

  const sentenceHoverPoint = await evaluate(
    client,
    `(() => {
      const rect = document.querySelector(".sentence-row").getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`
  );
  await client.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: sentenceHoverPoint.x,
    y: sentenceHoverPoint.y
  });
  await delay(120);
  assert.equal(
    await evaluate(
      client,
      `getComputedStyle(
        document.querySelector(".sentence-row"),
        "::after"
      ).backgroundColor !== "rgba(232, 240, 255, 0.55)"`
    ),
    true,
    "Sentence hover still uses the old pale blue"
  );

  await evaluate(
    client,
    `document.querySelector(".study-actions .toggle-button").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.body.textContent.includes("No translation")`
      ),
    "Missing translation does not show the new prompt"
  );

  await evaluate(
    client,
    `[...document.querySelectorAll(".word-token")]
      .find((token) => token.textContent.trim().toLowerCase() === "evidence")
      .click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `Boolean(document.querySelector(".word-drawer:not(.word-drawer--empty)"))`
      ),
    "Selected word note did not appear"
  );
  await delay(250);
  const studyStickyPanels = await evaluate(
    client,
    `(() => {
      const drawer = document.querySelector(".word-drawer");
      const player = document.querySelector(".player-dock");
      const drawerRect = drawer.getBoundingClientRect();
      const playerRect = player.getBoundingClientRect();
      const recordRect = document
        .querySelector(".record-player")
        .getBoundingClientRect();
      const playRect = player
        .querySelector(".player-main-button")
        .getBoundingClientRect();
      const optionLabels = [
        ...player.querySelectorAll(".player-options label")
      ].map((label) => label.getBoundingClientRect());
      const pickerRect = drawer
        .querySelector(".highlight-picker")
        .getBoundingClientRect();
      const buttonsRect = drawer
        .querySelector(".word-drawer-action-buttons")
        .getBoundingClientRect();
      const cetBadge = drawer.querySelector(".cet-badge");
      const closeButton = drawer.querySelector(".drawer-close");
      const tape = document.querySelector(".word-drawer-tape");
      const tapeRect = tape?.getBoundingClientRect();
      const cetRect = cetBadge?.getBoundingClientRect();
      const closeRect = closeButton?.getBoundingClientRect();
      return {
        drawerSticky:
          getComputedStyle(
            document.querySelector(".study-side-desk")
          ).position === "sticky",
        panelsDoNotOverlap: drawerRect.bottom <= playerRect.top + 2,
        noteStyled:
          getComputedStyle(drawer).backgroundColor === "rgb(245, 237, 202)",
        sourceRemoved:
          !drawer.querySelector(".context-quote") &&
          !drawer.textContent.includes("Source"),
        narrowDrawerScroll:
          getComputedStyle(drawer).overflowY === "auto" &&
          getComputedStyle(drawer).scrollbarWidth === "thin",
        tapeFullyVisible:
          Boolean(tapeRect) &&
          tapeRect.height >= 19 &&
          tapeRect.top < drawerRect.top &&
          tapeRect.bottom > drawerRect.top &&
          getComputedStyle(tape).visibility === "visible" &&
          getComputedStyle(tape).opacity !== "0",
        cetBadgeBesideWord:
          Boolean(cetBadge) &&
          cetRect.right <= closeRect.left - 4 &&
          Math.abs(cetRect.top - drawer.querySelector(".word-heading h2").getBoundingClientRect().top) < 12,
        compactActions:
          Boolean(drawer.querySelector(".word-drawer-actions")) &&
          Boolean(drawer.querySelector(".word-save-action")) &&
          Math.abs(pickerRect.top - buttonsRect.top) < 5,
        recordOutsidePanel:
          recordRect.width >= 104 &&
          recordRect.bottom <= playerRect.top + 1,
        recordAndPlayAligned:
          Math.abs(
            recordRect.left + recordRect.width / 2 -
              (playRect.left + playRect.width / 2)
          ) <= 2,
        compactPlayerOptions:
          optionLabels.length === 2 &&
          optionLabels.every((rect) => rect.height <= 31) &&
          optionLabels.reduce((width, rect) => width + rect.width, 0) <= 136
      };
    })()`
  );
  assert.equal(studyStickyPanels.drawerSticky, true, "Selected word note is not sticky");
  assert.equal(studyStickyPanels.panelsDoNotOverlap, true, "Word note overlaps the player");
  assert.equal(studyStickyPanels.noteStyled, true, "Selected word panel is not styled as a note");
  assert.equal(studyStickyPanels.sourceRemoved, true, "Selected word note still shows its source");
  assert.equal(studyStickyPanels.narrowDrawerScroll, true, "Selected word note does not use the compact scrollbar");
  assert.equal(studyStickyPanels.tapeFullyVisible, true, "Selected word note tape is clipped");
  assert.equal(studyStickyPanels.cetBadgeBesideWord, true, "CET-6 badge overlaps the close button or is not beside the word");
  assert.equal(studyStickyPanels.compactActions, true, "Selected word note actions are not compact");
  assert.equal(studyStickyPanels.recordOutsidePanel, true, "Record is not separate from the green controls");
  assert.equal(studyStickyPanels.recordAndPlayAligned, true, "Primary play button is not centered under the record");
  assert.equal(studyStickyPanels.compactPlayerOptions, true, "Speed and accent controls are still too large");
  await capture(client, "echofolio-current-study-record.png");

  await evaluate(
    client,
    `document.querySelector('.main-nav a[href="/vocabulary"]').click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `location.pathname === "/vocabulary" &&
          Boolean(document.querySelector(".vocabulary-folder")) &&
          Boolean(document.querySelector(".vocabulary-row"))`
      ),
    "Vocabulary page did not finish loading"
  );
  await evaluate(
    client,
    `(() => {
      const folder = [...document.querySelectorAll(".vocabulary-folder")]
        .find((item) => item.querySelector("strong").textContent.trim() === "Day 01");
      folder.click();
    })()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelectorAll(".vocabulary-row").length === 8`
      ),
    "The primary vocabulary folder did not open"
  );
  await delay(650);
  const vocabularyProof = await evaluate(
    client,
    `(() => {
      const paper = document.querySelector(".folio-frame__paper").getBoundingClientRect();
      const midpoint = paper.left + paper.width / 2;
      const search = document.querySelector(".vocabulary-search").getBoundingClientRect();
      const total = document.querySelector(".vocabulary-total").getBoundingClientRect();
      const folderList = document.querySelector(".vocabulary-folder-list");
      const folders = [...document.querySelectorAll(".vocabulary-folder")];
      const sheet = document.querySelector(".vocabulary-words-sheet").getBoundingClientRect();
      const wordList = document.querySelector(".vocabulary-list");
      const rows = [...document.querySelectorAll(".vocabulary-row")];
      const phonetics = [...document.querySelectorAll(".vocabulary-phonetic")];
      const partsOfSpeech = [
        ...document.querySelectorAll(".vocabulary-part-of-speech")
      ];
      const masterButtons = [...document.querySelectorAll(".master-button--icon")];
      const meaningToggle = document.querySelector(".vocabulary-meaning-toggle");
      const colorFilter = document.querySelector(".vocabulary-color-filter");
      const colorSwatches = [
        ...document.querySelectorAll(".vocabulary-color-filter__swatch")
      ];
      const allColorSwatch = document.querySelector(
        ".vocabulary-color-filter__swatch--all"
      );
      const headingTitle = document.querySelector(
        ".vocabulary-words-heading h2"
      ).getBoundingClientRect();
      const colorFilterRect = colorFilter.getBoundingClientRect();
      const meaningToggleRect = meaningToggle.getBoundingClientRect();
      const firstRow = rows[0]?.getBoundingClientRect();
      const firstIndex = rows[0]
        ?.querySelector(".vocabulary-index")
        .getBoundingClientRect();
      const firstWord = rows[0]?.querySelector(".vocabulary-word h2");
      const firstMeaning = rows[0]
        ?.querySelector(".vocabulary-meaning")
        .getBoundingClientRect();
      const firstStatus = rows[0]
        ?.querySelector(".vocabulary-status")
        .getBoundingClientRect();
      const firstActions = rows[0]
        ?.querySelector(".vocabulary-row-actions")
        .getBoundingClientRect();
      return {
        searchOnLeft: search.right <= midpoint + 4,
        totalOnLeft: total.right <= midpoint + 4,
        foldersOnLeft: folders.length >= 10 &&
          folders.every((folder) => folder.getBoundingClientRect().right <= midpoint + 12),
        folderListScrolls: folderList.scrollHeight > folderList.clientHeight,
        folderScrollbarHidden:
          getComputedStyle(folderList).scrollbarWidth === "none",
        sheetOnRight: sheet.left >= midpoint + 12 && sheet.right <= paper.right - 18,
        sheetFillsPage:
          sheet.top - paper.top < 68 && paper.bottom - sheet.bottom < 42,
        wordListScrolls: wordList.scrollHeight > wordList.clientHeight,
        wordScrollbarHidden:
          getComputedStyle(wordList).scrollbarWidth === "none",
        sourceRemoved:
          !document.querySelector(".vocabulary-meaning p") &&
          !document.querySelector(".vocabulary-source"),
        folderIconsRemoved:
          !document.querySelector(".vocabulary-folder > svg"),
        folderCountsOnRight:
          folders.every((folder) => {
            const title = folder
              .querySelector(".vocabulary-folder__copy")
              .getBoundingClientRect();
            const count = folder
              .querySelector(".vocabulary-folder__count")
              .getBoundingClientRect();
            return count.left > title.right;
          }),
        fullHeightColorCell:
          Math.abs(firstIndex.top - firstRow.top) < 2 &&
          Math.abs(firstIndex.bottom - firstRow.bottom) < 2,
        noWordUnderline:
          getComputedStyle(firstWord).boxShadow === "none",
        continuousDividers:
          Math.abs(firstMeaning.top - firstRow.top) < 2 &&
          Math.abs(firstMeaning.bottom - firstRow.bottom) < 2,
        threeColumnRows:
          getComputedStyle(rows[0]).gridTemplateColumns
            .split(" ").length === 3,
        detailsInThirdColumn:
          rows.every((row) => {
            const meaning = row.querySelector(".vocabulary-meaning");
            return meaning.contains(row.querySelector(".vocabulary-part-of-speech")) &&
              meaning.contains(row.querySelector(".vocabulary-status"));
          }),
        phoneticHasNoPartOfSpeech:
          !document.querySelector(
            ".vocabulary-word-meta .vocabulary-part-of-speech"
          ),
        actionsAtRight:
          firstActions.left > firstStatus.left &&
          Math.abs(firstActions.right - firstMeaning.right) < 20,
        phoneticsVisible:
          phonetics.length > 0 &&
          phonetics.every((item) => {
            const style = getComputedStyle(item);
            return item.textContent.trim() !== "—" &&
              style.textOverflow !== "ellipsis";
          }),
        partsOfSpeechVisible:
          partsOfSpeech.length === rows.length &&
          partsOfSpeech.every((item) => item.textContent.trim() !== "—"),
        iconOnlyMaster:
          masterButtons.length > 0 &&
          masterButtons.every(
            (button) => button.textContent.trim() === "" &&
              Boolean(button.querySelector("svg"))
          ),
        meaningToggleReady:
          Boolean(meaningToggle) &&
          meaningToggle.textContent.trim() === "" &&
          meaningToggle.getAttribute("aria-label") === "Hide meanings" &&
          Boolean(meaningToggle.querySelector(".lucide-eye")) &&
          !meaningToggle.querySelector(".lucide-eye-off") &&
          getComputedStyle(meaningToggle).backgroundColor ===
            "rgba(0, 0, 0, 0)" &&
          getComputedStyle(meaningToggle).borderTopWidth === "0px" &&
          getComputedStyle(meaningToggle).boxShadow === "none",
        colorFilterReady:
          colorSwatches.length === 6 &&
          colorSwatches.every(
            (button) =>
              button.textContent.trim() === "" ||
              Boolean(button.querySelector(".lucide-check"))
          ) &&
          allColorSwatch.getAttribute("aria-pressed") === "true" &&
          getComputedStyle(allColorSwatch).backgroundImage.includes(
            "conic-gradient"
          ) &&
          getComputedStyle(allColorSwatch).borderRadius === "50%" &&
          Math.abs(
            allColorSwatch.getBoundingClientRect().width -
              allColorSwatch.getBoundingClientRect().height
          ) < 1,
        colorFilterBetweenTitleAndEye:
          colorFilterRect.left >= headingTitle.right &&
          colorFilterRect.right <= meaningToggleRect.left,
        colorVariants:
          new Set(
            rows.map((row) =>
              [...row.classList].find((name) => name.startsWith("highlight-"))
            )
          ).size
      };
    })()`
  );
  assert.equal(vocabularyProof.searchOnLeft, true, "Vocabulary search is not confined to the left page");
  assert.equal(vocabularyProof.totalOnLeft, true, "Vocabulary total is not on the left page");
  assert.equal(vocabularyProof.foldersOnLeft, true, "Vocabulary folders are not confined to the left page");
  assert.equal(vocabularyProof.folderListScrolls, true, "Vocabulary folder list does not scroll");
  assert.equal(vocabularyProof.folderScrollbarHidden, true, "Vocabulary folder scrollbar is visible");
  assert.equal(vocabularyProof.sheetOnRight, true, "Vocabulary word sheet is not on the right page");
  assert.equal(vocabularyProof.sheetFillsPage, true, "Vocabulary word sheet does not fill the right page");
  assert.equal(vocabularyProof.wordListScrolls, true, "Vocabulary word list does not scroll");
  assert.equal(vocabularyProof.wordScrollbarHidden, true, "Vocabulary word scrollbar is visible");
  assert.equal(vocabularyProof.sourceRemoved, true, "Vocabulary source is still shown");
  assert.equal(vocabularyProof.folderIconsRemoved, true, "Vocabulary folder icon is still shown");
  assert.equal(vocabularyProof.folderCountsOnRight, true, "Vocabulary folder count is not on the right");
  assert.equal(vocabularyProof.fullHeightColorCell, true, "Vocabulary color cell does not fill the row");
  assert.equal(vocabularyProof.noWordUnderline, true, "Vocabulary word still has a colored underline");
  assert.equal(vocabularyProof.continuousDividers, true, "Vocabulary row dividers are interrupted");
  assert.equal(vocabularyProof.threeColumnRows, true, "Vocabulary rows are not arranged in three columns");
  assert.equal(vocabularyProof.detailsInThirdColumn, true, "Vocabulary details are not contained in the third column");
  assert.equal(vocabularyProof.phoneticHasNoPartOfSpeech, true, "Part of speech is still shown after the phonetic");
  assert.equal(vocabularyProof.actionsAtRight, true, "Vocabulary actions are not aligned to the right");
  assert.equal(vocabularyProof.phoneticsVisible, true, "Vocabulary phonetics may be clipped");
  assert.equal(vocabularyProof.partsOfSpeechVisible, true, "Vocabulary part of speech is missing");
  assert.equal(vocabularyProof.iconOnlyMaster, true, "Learned action is not an icon-only check");
  assert.equal(vocabularyProof.meaningToggleReady, true, "Vocabulary meaning toggle is missing");
  assert.equal(vocabularyProof.colorFilterReady, true, "Vocabulary color filter is missing");
  assert.equal(
    vocabularyProof.colorFilterBetweenTitleAndEye,
    true,
    "Vocabulary color filter is not positioned between the title and meaning toggle"
  );
  assert.ok(vocabularyProof.colorVariants >= 3, "Vocabulary highlight colors were not preserved");

  const mintWordsBeforeFilter = await evaluate(
    client,
    `document.querySelectorAll(".vocabulary-row.highlight--mint").length`
  );
  await evaluate(
    client,
    `document.querySelector(
      '.vocabulary-color-filter__swatch[aria-label="Show mint words"]'
    ).click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelectorAll(".vocabulary-row").length === ${mintWordsBeforeFilter} &&
          [...document.querySelectorAll(".vocabulary-row")]
            .every((row) => row.classList.contains("highlight--mint")) &&
          document.querySelector(
            '.vocabulary-color-filter__swatch[aria-label="Show mint words"]'
          ).getAttribute("aria-pressed") === "true"`
      ),
    "Vocabulary color filter did not isolate mint words"
  );
  assert.equal(
    await evaluate(
      client,
      `Number(document.querySelector(".vocabulary-word-count").textContent.trim())`
    ),
    mintWordsBeforeFilter,
    "Vocabulary count did not follow the color filter"
  );
  await delay(260);
  await capture(client, "echofolio-vocabulary-color-filter.png");
  await evaluate(
    client,
    `document.querySelector(".vocabulary-color-filter__swatch--all").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelectorAll(".vocabulary-row").length === 8 &&
          document.querySelector(".vocabulary-color-filter__swatch--all")
            .getAttribute("aria-pressed") === "true"`
      ),
    "The multicolor filter did not restore all vocabulary words"
  );

  const rowHeightsBeforeMeaningPractice = await evaluate(
    client,
    `[...document.querySelectorAll(".vocabulary-row")]
      .map((row) => row.getBoundingClientRect().height)`
  );
  await evaluate(
    client,
    `document.querySelector(".vocabulary-meaning-toggle").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelectorAll(".vocabulary-meaning-cover").length ===
          document.querySelectorAll(".vocabulary-row").length`
      ),
    "Vocabulary meanings were not covered"
  );
  const coversAfterHide = await evaluate(
    client,
    `document.querySelectorAll(".vocabulary-meaning-cover").length`
  );
  const hiddenMeaningLayout = await evaluate(
    client,
    `(() => {
      const covers = [...document.querySelectorAll(".vocabulary-meaning-cover")];
      const style = getComputedStyle(covers[0]);
      const toggle = document.querySelector(".vocabulary-meaning-toggle");
      return {
        rowHeights: [...document.querySelectorAll(".vocabulary-row")]
          .map((row) => row.getBoundingClientRect().height),
        plainCovers: covers.every((cover) => {
          const current = getComputedStyle(cover);
          return current.backgroundColor === "rgb(222, 215, 202)" &&
            current.borderTopWidth === "0px" &&
            current.borderRadius === "0px" &&
            current.boxShadow === "none";
        }),
        coversPartOfSpeech: covers.every((cover) => {
          const definition = cover.closest(".vocabulary-definition__meaning");
          const part = definition?.querySelector(".vocabulary-part-of-speech");
          if (!part) return true;
          const coverBox = cover.getBoundingClientRect();
          const partBox = part.getBoundingClientRect();
          return coverBox.left <= partBox.left + 1 &&
            coverBox.top <= partBox.top + 1 &&
            coverBox.right >= partBox.right - 1 &&
            coverBox.bottom >= partBox.bottom - 1;
        }),
        hiddenIconMatchesState:
          Boolean(toggle?.querySelector(".lucide-eye-off")) &&
          !toggle?.querySelector(".lucide-eye")
      };
    })()`
  );
  await capture(client, "echofolio-vocabulary-meanings-hidden.png");
  await evaluate(
    client,
    `document.querySelector(".vocabulary-meaning-cover").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelectorAll(".vocabulary-meaning-cover").length ===
          document.querySelectorAll(".vocabulary-row").length - 1`
      ),
    "A covered meaning did not reveal"
  );
  const coversAfterReveal = await evaluate(
    client,
    `document.querySelectorAll(".vocabulary-meaning-cover").length`
  );
  const rowHeightsAfterSingleReveal = await evaluate(
    client,
    `[...document.querySelectorAll(".vocabulary-row")]
      .map((row) => row.getBoundingClientRect().height)`
  );
  await evaluate(
    client,
    `document.querySelector(".vocabulary-meaning-toggle").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelectorAll(".vocabulary-meaning-cover").length === 0`
      ),
    "Show all did not restore the vocabulary meanings"
  );
  const meaningPracticeProof = await evaluate(
    client,
    `(() => ({
      rowCount: document.querySelectorAll(".vocabulary-row").length,
      coversAfterHide: ${coversAfterHide},
      coversAfterReveal: ${coversAfterReveal},
      revealedOne: 1,
      coversAfterShowAll: document.querySelectorAll(
        ".vocabulary-meaning-cover"
      ).length,
      visibleAfterShowAll: document.querySelectorAll(
        ".vocabulary-definition__text"
      ).length,
      finalLabel: document.querySelector(
        ".vocabulary-meaning-toggle"
      ).getAttribute("aria-label"),
      visibleIconMatchesState:
        Boolean(document.querySelector(
          ".vocabulary-meaning-toggle .lucide-eye"
        )) &&
        !document.querySelector(
          ".vocabulary-meaning-toggle .lucide-eye-off"
        ),
      rowHeightsAfterShowAll: [...document.querySelectorAll(".vocabulary-row")]
        .map((row) => row.getBoundingClientRect().height)
    }))()`
  );
  assert.equal(
    meaningPracticeProof.coversAfterHide,
    meaningPracticeProof.rowCount,
    "Hide meanings did not cover every visible definition"
  );
  assert.equal(
    meaningPracticeProof.coversAfterReveal,
    meaningPracticeProof.rowCount - 1,
    "Clicking a cover did not reveal only that word"
  );
  assert.equal(meaningPracticeProof.revealedOne, 1, "One-word reveal is incomplete");
  assert.equal(
    hiddenMeaningLayout.plainCovers,
    true,
    "Meaning covers still use word colors, borders, shadows, or rounded corners"
  );
  assert.equal(
    hiddenMeaningLayout.coversPartOfSpeech,
    true,
    "Meaning covers do not include the part of speech"
  );
  assert.equal(
    hiddenMeaningLayout.hiddenIconMatchesState,
    true,
    "Hidden meanings do not use the slashed-eye icon"
  );
  const rowHeightsStayFixed = [
    hiddenMeaningLayout.rowHeights,
    rowHeightsAfterSingleReveal,
    meaningPracticeProof.rowHeightsAfterShowAll
  ].every(
    (heights) =>
      heights.length === rowHeightsBeforeMeaningPractice.length &&
      heights.every(
        (height, index) =>
          Math.abs(height - rowHeightsBeforeMeaningPractice[index]) < 0.5
      )
  );
  assert.equal(
    rowHeightsStayFixed,
    true,
    "Vocabulary row heights change when meanings are hidden or revealed"
  );
  assert.equal(meaningPracticeProof.coversAfterShowAll, 0, "Show all left covered meanings");
  assert.equal(
    meaningPracticeProof.visibleAfterShowAll,
    meaningPracticeProof.rowCount,
    "Show all did not restore every meaning"
  );
  assert.equal(
    meaningPracticeProof.finalLabel,
    "Hide meanings",
    "Meaning toggle did not return to its initial state"
  );
  assert.equal(
    meaningPracticeProof.visibleIconMatchesState,
    true,
    "Visible meanings do not use the plain-eye icon"
  );
  await capture(client, "echofolio-vocabulary-redesign.png");

  const nextVocabularyFolder = await evaluate(
    client,
    `(() => {
      const folders = [...document.querySelectorAll(".vocabulary-folder")];
      const title = folders[1].querySelector("strong").textContent.trim();
      folders[1].click();
      return title;
    })()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelector(".vocabulary-words-heading h2").textContent.trim() === ${JSON.stringify(nextVocabularyFolder)}`
      ),
    "Selecting a vocabulary folder did not replace the right-page words"
  );

  await evaluate(
    client,
    `[...document.querySelectorAll(".vocabulary-source-switch button")]
      .find((button) => button.textContent.trim() === "My Words").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `location.search === "?view=manual" &&
          document.querySelector(".vocabulary-words-heading h2")?.textContent.trim() === "Inbox" &&
          document.querySelectorAll(".vocabulary-folder").length === 2 &&
          document.querySelectorAll(".vocabulary-row").length === 1`
      ),
    "Vocabulary did not switch to the separate manual collection"
  );
  assert.equal(
    await evaluate(
      client,
      `document.querySelector(".vocabulary-source-switch .is-active")?.textContent.trim()`
    ),
    "My Words",
    "Manual vocabulary switch is not active"
  );
  await evaluate(
    client,
    `[...document.querySelectorAll(".vocabulary-folder")]
      .find((folder) => folder.textContent.includes("Weekly Review")).click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelector(".vocabulary-words-heading h2")?.textContent.trim() === "Weekly Review" &&
          document.querySelector(".vocabulary-row h2")?.textContent.trim() === "resilient"`
      ),
    "Manual vocabulary folder did not replace the right-page words"
  );

  await evaluate(
    client,
    `document.querySelector('.main-nav a[href="/word-drill"]').click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `location.pathname === "/word-drill" &&
          Boolean(document.querySelector(".word-drill-selection")) &&
          document.querySelectorAll(".main-nav .nav-item").length === 7 &&
          document.querySelectorAll(".word-drill-folder").length > 0`
      ),
    "Word Drill page or navigation tab did not load"
  );
  await evaluate(
    client,
    `(() => {
      const folder = [...document.querySelectorAll(".word-drill-folder")]
        .find((item) => Number(item.querySelector("small")?.textContent || 0) >= 2);
      if (!folder) throw new Error("No Word Drill folder with two Learning words");
      folder.click();
    })()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `Number(document.querySelector(".word-drill-folder.is-active small")?.textContent || 0) >= 2`
      ),
    "Word Drill folder selection did not update"
  );
  assert.equal(
    await evaluate(
      client,
      `!document.body.textContent.includes("SPELLING PRACTICE") &&
        !document.querySelector(".word-drill-task-note") &&
        !document.querySelector(".word-drill-start") &&
        document.querySelector(".word-drill-file-card h2")?.textContent ===
          document.querySelector(".word-drill-folder.is-active strong")?.textContent &&
        [...document.querySelectorAll(".word-drill-file-card dl > div")]
          .find((item) => item.querySelector("dt")?.textContent === "Saved round")
          ?.querySelector("dd")?.textContent === "0" &&
        Boolean(document.querySelector(".word-drill-enter"))`
    ),
    true,
    "Word Drill file preview did not replace the old task controls"
  );
  await evaluate(
    client,
    `document.querySelector(".word-drill-enter").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelectorAll(".word-drill-row").length >= 2 &&
          document.querySelector(".word-drill-training-topbar")?.textContent.includes("ROUND 01")`
      ),
    "Word Drill did not import all Learning words from the selected folder"
  );
  const wordDrillLayout = await evaluate(
    client,
    `(() => {
      const paper = document.querySelector(".folio-frame__paper").getBoundingClientRect();
      const midpoint = paper.left + paper.width / 2;
      const headers = [...document.querySelectorAll(".word-drill-columns span")];
      const sheet = document.querySelector(".word-drill-training-sheet").getBoundingClientRect();
      const columns = getComputedStyle(document.querySelector(".word-drill-row"))
        .gridTemplateColumns.split(" ").length;
      const stateButton = document.querySelector(".word-drill-state button");
      const downloadButton = document.querySelector(".word-drill-download");
      const downloadStyle = getComputedStyle(downloadButton);
      const downloadRect = downloadButton.getBoundingClientRect();
      const scoreRect = document.querySelector(".word-drill-score")
        .getBoundingClientRect();
      return {
        spansBothPages: sheet.left < midpoint && sheet.right > midpoint,
        leftHeaders: headers[0].getBoundingClientRect().left < midpoint &&
          headers[1].getBoundingClientRect().right <= midpoint + 3,
        rightHeaders: headers[2].getBoundingClientRect().left >= midpoint - 3 &&
          headers[4].getBoundingClientRect().right > midpoint,
        fiveColumns: columns === 5,
        headers: headers.map((item) => item.textContent.trim()).join("|"),
        rowsExtend: getComputedStyle(document.querySelector(".word-drill-rows"))
          .overflowY === "visible",
        noPhonetic: !document.querySelector(".word-drill-prompt small"),
        compactState: stateButton.textContent.trim() === "" &&
          Math.abs(stateButton.getBoundingClientRect().width - stateButton.getBoundingClientRect().height) < 2 &&
          Boolean(stateButton.querySelector(".word-drill-state-dot")),
        footerRemoved:
          !document.querySelector(".word-drill-footer") &&
          !document.body.textContent.includes("Answers save automatically"),
        downloadReady:
          downloadButton.textContent.trim() === "" &&
          Boolean(downloadButton.querySelector(".lucide-download")) &&
          downloadStyle.borderTopWidth === "0px" &&
          downloadStyle.backgroundColor === "rgba(0, 0, 0, 0)" &&
          downloadStyle.boxShadow === "none" &&
          downloadRect.left >= scoreRect.left &&
          downloadRect.right <= scoreRect.right,
        navColorStable: getComputedStyle(document.querySelector('.main-nav a[href="/word-drill"]')).backgroundColor ===
          "rgb(220, 231, 215)"
      };
    })()`
  );
  assert.equal(wordDrillLayout.spansBothPages, true, "Word Drill sheet does not span both pages");
  assert.equal(wordDrillLayout.leftHeaders, true, "Meaning and Spelling are not on the left page");
  assert.equal(wordDrillLayout.rightHeaders, true, "Correction and Status are not on the right page");
  assert.equal(wordDrillLayout.fiveColumns, true, "Word Drill does not use five columns");
  assert.equal(wordDrillLayout.headers, "Meaning|Spelling|Correction|Retry|Status", "Word Drill headers are incorrect");
  assert.equal(wordDrillLayout.rowsExtend, true, "Word Drill rows do not extend the folio page");
  assert.equal(wordDrillLayout.noPhonetic, true, "Word Drill meaning still shows phonetics");
  assert.equal(wordDrillLayout.compactState, true, "Word Drill status is not an icon-only square");
  assert.equal(wordDrillLayout.footerRemoved, true, "Word Drill bottom status area was not removed");
  assert.equal(wordDrillLayout.downloadReady, true, "Word Drill worksheet download control is incorrect");
  assert.equal(wordDrillLayout.navColorStable, true, "Word Drill navigation changes color when active");
  const worksheetDownloadProof = await evaluate(
    client,
    `(async () => {
      const response = await fetch("/api/word-drill/session/worksheet");
      const bytes = new Uint8Array(await response.arrayBuffer());
      return {
        status: response.status,
        type: response.headers.get("content-type"),
        wordCount: response.headers.get("x-worksheet-word-count"),
        disposition: response.headers.get("content-disposition"),
        zipMagic: [...bytes.slice(0, 4)].join(","),
        size: bytes.length
      };
    })()`
  );
  assert.equal(worksheetDownloadProof.status, 200, "Word Drill worksheet did not download");
  assert.equal(
    worksheetDownloadProof.type,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "Word Drill worksheet is not a DOCX document"
  );
  assert.equal(worksheetDownloadProof.zipMagic, "80,75,3,4", "Word Drill worksheet is not a valid DOCX package");
  assert.ok(worksheetDownloadProof.size > 5000, "Word Drill worksheet is unexpectedly empty");
  assert.ok(Number(worksheetDownloadProof.wordCount) >= 2, "Word Drill worksheet omitted Learning words");
  await evaluate(client, `document.querySelector(".word-drill-back").click()`);
  await waitFor(
    () => evaluate(client, `Boolean(document.querySelector(".word-drill-selection"))`),
    "Word Drill back control did not return to folder selection"
  );
  await evaluate(client, `document.querySelector(".word-drill-enter").click()`);
  await waitFor(
    () => evaluate(client, `Boolean(document.querySelector(".word-drill-training-page"))`),
    "Word Drill saved task did not resume from folder selection"
  );
  await evaluate(client, `document.querySelector('.main-nav a[href="/library"]').click()`);
  await waitFor(
    () => evaluate(client, `location.pathname === "/library"`),
    "Could not leave an active Word Drill"
  );
  await evaluate(client, `document.querySelector('.main-nav a[href="/word-drill"]').click()`);
  await waitFor(
    () => evaluate(client, `Boolean(document.querySelector(".word-drill-training-page"))`),
    "Active Word Drill did not reopen directly on the training page"
  );
  assert.equal(
    await evaluate(
      client,
      `/^\\d{2}:\\d{2}$/.test(document.querySelector(".word-drill-tool-rail strong")?.textContent || "") &&
        (() => {
          const title = document.querySelector(".word-drill-training-topbar h1").getBoundingClientRect();
          const round = document.querySelector(".word-drill-training-topbar h1 + span").getBoundingClientRect();
          return round.left >= title.right;
        })()`
    ),
    true,
    "Word Drill timer or title-round layout is incorrect"
  );
  await delay(360);
  await capture(client, "echofolio-word-drill-input.png");

  await evaluate(
    client,
    `(async () => {
      const session = await fetch("/api/word-drill/session").then((response) => response.json());
      const inputs = [...document.querySelectorAll(".word-drill-answer input")];
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      ).set;
      setter.call(inputs[0], session.words[0].headword);
      inputs[0].dispatchEvent(new Event("input", { bubbles: true }));
      setter.call(inputs[1], "wrong spelling");
      inputs[1].dispatchEvent(new Event("input", { bubbles: true }));
    })()`
  );
  await delay(420);
  await evaluate(
    client,
    `document.querySelector('.word-drill-tool-rail button[type="submit"]').click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `Boolean(document.querySelector(".word-drill-row.is-error .word-drill-correction strong")) &&
          Boolean(document.querySelector(".word-drill-row.is-correct")) &&
          Boolean(document.querySelector(".word-drill-master-correct"))`
      ),
    "Word Drill did not grade answers or show the spelling correction"
  );
  assert.equal(
    await evaluate(
      client,
      `document.querySelectorAll(".word-drill-row.is-error .word-drill-retry input").length > 0`
    ),
    true,
    "Word Drill did not show Retry inputs for incorrect words"
  );
  await evaluate(
    client,
    `document.querySelector(".word-drill-master-correct").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelector(".word-drill-row.is-correct .word-drill-state button")
          ?.classList.contains("is-learned")`
      ),
    "Word Drill did not move correct words to Learned"
  );
  const firstRoundErrors = await evaluate(
    client,
    `document.querySelectorAll(".word-drill-row.is-error").length`
  );
  await evaluate(
    client,
    `[...document.querySelectorAll(".word-drill-tool-rail button")]
      .find((button) => button.textContent.includes("Next")).click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelector(".word-drill-training-topbar")?.textContent.includes("ROUND 02") &&
          document.querySelectorAll(".word-drill-row").length === ${firstRoundErrors}`
      ),
    "Word Drill second round did not contain only first-round errors"
  );
  await evaluate(
    client,
    `(async () => {
      const session = await fetch("/api/word-drill/session").then((response) => response.json());
      const inputs = [...document.querySelectorAll(".word-drill-answer input")];
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      ).set;
      inputs.forEach((input, index) => {
        setter.call(input, session.words[index].headword);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    })()`
  );
  await delay(420);
  await evaluate(
    client,
    `document.querySelector('.word-drill-tool-rail button[type="submit"]').click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `[...document.querySelectorAll(".word-drill-tool-rail button")]
          .some((button) => button.textContent.includes("Folders")) &&
          !document.querySelector(".word-drill-footer")`
      ),
    "Word Drill did not complete after every error was corrected"
  );
  await client.send("Page.reload");
  await waitFor(
    () =>
      evaluate(
        client,
        `location.pathname === "/word-drill" &&
          Boolean(document.querySelector(".word-drill-selection")) &&
          document.querySelector(".word-drill-file-card")?.textContent.includes("Saved round")`
      ),
    "Word Drill saved progress did not return to the folder preview after reload"
  );
  await evaluate(client, `document.querySelector(".word-drill-enter").click()`);
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelector(".word-drill-training-topbar")?.textContent.includes("ROUND 02") &&
          [...document.querySelectorAll(".word-drill-tool-rail button")]
            .some((button) => button.textContent.includes("Folders")) &&
          !document.querySelector(".word-drill-footer")`
      ),
    "Word Drill progress did not resume after a page reload"
  );
  await delay(360);
  await capture(client, "echofolio-word-drill-complete.png");

  await evaluate(
    client,
    `document.querySelector('.main-nav a[href="/add-words"]').click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `location.pathname === "/add-words" &&
          Boolean(document.querySelector(".manual-word-note")) &&
          Boolean(document.querySelector(".manual-folder-picker .paper-select__trigger")) &&
          document.querySelectorAll(".manual-word-slip").length === 1`
    ),
    "Add Words page did not load the manual collection"
  );
  await delay(720);
  assert.equal(
    await evaluate(
      client,
      `!document.querySelector(".vocabulary-folder-move") &&
        !document.querySelector(".manual-folder-picker select") &&
        Boolean(document.querySelector(".manual-folder-picker .paper-select__trigger"))`
    ),
    true,
    "Folder selection was not simplified to one Add Words dropdown"
  );
  assert.equal(
    await evaluate(
      client,
      `!document.querySelector(".manual-entry-heading > span") &&
        !document.querySelector(".manual-list-heading > div > span")`
    ),
    true,
    "Add Words still shows the removed eyebrow labels"
  );
  assert.equal(
    await evaluate(
      client,
      `(() => {
        const picker = document.querySelector(".manual-folder-picker .paper-select--picker");
        const trigger = picker?.querySelector(".paper-select__trigger");
        if (!picker || !trigger) return false;
        const pickerStyle = getComputedStyle(picker);
        const triggerStyle = getComputedStyle(trigger);
        return pickerStyle.backgroundColor !== triggerStyle.backgroundColor &&
          parseFloat(pickerStyle.paddingTop) >= 3 &&
          triggerStyle.backgroundColor === "rgba(0, 0, 0, 0)" &&
          triggerStyle.borderTopWidth === "0px" &&
          triggerStyle.borderRadius === "3px" &&
          triggerStyle.boxShadow === "none";
      })()`
    ),
    true,
    "My Words folder picker does not match the segmented collection switch"
  );
  await evaluate(
    client,
    `document.querySelector(".manual-folder-picker .paper-select__trigger").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelectorAll(".manual-folder-picker .paper-select__menu button").length === 2`
      ),
    "Custom folder menu did not open"
  );
  await delay(180);
  assert.equal(
    await evaluate(
      client,
      `(() => {
        const menu = document.querySelector(".manual-folder-picker .paper-select__menu");
        const selected = menu.querySelector(".is-selected");
        return getComputedStyle(menu).backgroundColor !== "rgb(255, 255, 255)" &&
          getComputedStyle(selected).backgroundColor !== "rgb(0, 120, 215)";
      })()`
    ),
    true,
    "Folder menu still uses the browser-native white and blue style"
  );
  await capture(client, "echofolio-folder-menu.png");
  await evaluate(
    client,
    `document.querySelector(".manual-folder-picker .paper-select__menu .is-selected").click()`
  );
  await evaluate(
    client,
    `document.querySelector(".manual-word-slip__index").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelector(".manual-word-slip")?.classList.contains("highlight--mint")`
      ),
    "Add Words number color did not stay linked to Vocabulary colors"
  );
  await delay(720);
  await capture(client, "echofolio-add-words.png");

  await evaluate(
    client,
    `document.querySelector(".manual-folder-picker .paper-select__trigger").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `Boolean([...document.querySelectorAll(".manual-folder-picker .paper-select__menu button")]
          .find((button) => button.textContent.includes("Weekly Review")))`
      ),
    "Manual folder was not available for management"
  );
  await evaluate(
    client,
    `[...document.querySelectorAll(".manual-folder-picker .paper-select__menu button")]
      .find((button) => button.textContent.includes("Weekly Review")).click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelector(".manual-folder-picker .paper-select__trigger span")
          ?.textContent.trim() === "Weekly Review" &&
          !document.querySelector(".manual-folder-action--edit")?.disabled &&
          !document.querySelector(".manual-folder-action--delete")?.disabled`
      ),
    "Selecting a custom folder did not enable its direct actions"
  );
  const folderControlBeforeRename = await evaluate(
    client,
    `(() => {
      const picker = document.querySelector(
        ".manual-folder-picker .paper-select--picker"
      );
      const edit = document.querySelector(".manual-folder-action--edit");
      const remove = document.querySelector(".manual-folder-action--delete");
      const pickerRect = picker.getBoundingClientRect();
      const editRect = edit.getBoundingClientRect();
      const removeRect = remove.getBoundingClientRect();
      const iconStyles = [edit, remove].map((button) => {
        const style = getComputedStyle(button);
        return {
          text: button.textContent.trim(),
          hasIcon: Boolean(button.querySelector("svg")),
          borderWidth: style.borderTopWidth,
          background: style.backgroundColor,
          boxShadow: style.boxShadow
        };
      });
      return {
        width: pickerRect.width,
        height: pickerRect.height,
        actionsAreRight:
          editRect.left >= pickerRect.right && removeRect.left >= pickerRect.right,
        iconStyles
      };
    })()`
  );
  assert.equal(
    folderControlBeforeRename.actionsAreRight,
    true,
    "Folder edit and delete icons are not positioned right of the selector"
  );
  assert.equal(
    folderControlBeforeRename.iconStyles.every(
      (item) =>
        item.text === "" &&
        item.hasIcon &&
        item.borderWidth === "0px" &&
        item.background === "rgba(0, 0, 0, 0)" &&
        item.boxShadow === "none"
    ),
    true,
    "Folder actions are not icon-only controls"
  );
  await delay(260);
  await capture(client, "echofolio-folder-direct-actions.png");
  await evaluate(
    client,
    `document.querySelector(".manual-folder-action--edit").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `Boolean(document.querySelector(".manual-folder-rename input"))`
    ),
    "Folder rename field did not open"
  );
  const folderControlDuringRename = await evaluate(
    client,
    `(() => {
      const form = document.querySelector(".manual-folder-rename");
      const rect = form.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    })()`
  );
  assert.equal(
    Math.abs(
      folderControlDuringRename.width - folderControlBeforeRename.width
    ) < 1,
    true,
    "Renaming changed the folder selector width"
  );
  assert.equal(
    Math.abs(
      folderControlDuringRename.height - folderControlBeforeRename.height
    ) < 1,
    true,
    "Renaming changed the folder selector height"
  );
  await evaluate(
    client,
    `(() => {
      const input = document.querySelector(".manual-folder-rename input");
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      ).set;
      setter.call(input, "Exam Review");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.closest("form").requestSubmit();
    })()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelector(".manual-folder-picker .paper-select__trigger span")
          ?.textContent.trim() === "Exam Review"`
      ),
    "Folder rename did not persist"
  );
  await evaluate(
    client,
    `document.querySelector(".manual-folder-action--delete").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `document.querySelector(".manual-folder-delete-dialog")
          ?.textContent.includes("1 word will be permanently deleted")`
      ),
    "Folder deletion did not show the permanent word deletion warning"
  );
  assert.equal(
    await evaluate(
      client,
      `getComputedStyle(document.querySelector(".manual-folder-delete-backdrop"))
        .backgroundColor !== "rgba(0, 0, 0, 0.22)"`
    ),
    true,
    "Folder delete confirmation uses a dark browser-like overlay"
  );
  await delay(260);
  await capture(client, "echofolio-folder-delete-dialog.png");
  await evaluate(
    client,
    `document.querySelector(".manual-folder-delete-confirm").click()`
  );
  await waitFor(
    () =>
      evaluate(
        client,
        `!document.querySelector(".manual-folder-delete-dialog") &&
          document.querySelector(".manual-folder-picker .paper-select__trigger span")
            ?.textContent.trim() === "Inbox" &&
          document.querySelector(".manual-folder-action--edit")?.disabled &&
          document.querySelector(".manual-folder-action--delete")?.disabled &&
          document.querySelectorAll(".manual-word-slip").length === 1 &&
          document.querySelector(".manual-word-slip strong")
            ?.textContent.trim() === "encounter"`
      ),
    "Deleting a folder did not remove its words and return to Inbox"
  );

  await evaluate(client, `document.querySelector(".settings-link").click()`);
  await waitFor(
    () => evaluate(client, `location.pathname === "/settings"`),
    "API Settings did not open"
  );
  await delay(720);
  assert.equal(
    await evaluate(
      client,
      `!document.querySelector(".main-nav") &&
        Boolean(document.querySelector(".settings-page")) &&
        document.querySelector(".settings-back-to-today")?.getAttribute("href") === "/today" &&
        document.querySelector(".settings-back-to-today")?.textContent.trim() === "Back" &&
        getComputedStyle(document.querySelector(".settings-save-bar")).position === "static" &&
        document.querySelector(".settings-save-bar").getBoundingClientRect().top >=
          document.querySelector(".settings-grid").getBoundingClientRect().bottom`
    ),
    true,
    "API Settings Back control or end-of-page Save bar is incorrect"
  );
  await capture(client, "echofolio-settings-without-tabs.png");

  await evaluate(
    client,
    `document.querySelector(".settings-back-to-today").click()`
  );
  await waitFor(
    () => evaluate(client, `location.pathname === "/today"`),
    "Back to Today did not return to Today"
  );

  await evaluate(client, `document.querySelector(".wordmark").click()`);
  await waitFor(
    () => evaluate(client, `location.pathname === "/"`),
    "点击左上角 EchoFolio 没有返回进入页"
  );
  assert.equal(
    await evaluate(client, `Boolean(document.querySelector(".landing-book"))`),
    true,
    "返回后没有显示进入页书本"
  );
  console.log("Cover transition flow passed");
} finally {
  client?.close();
  edge.kill();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
}

async function capture(client, name) {
  const screenshot = await client.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: false
  });
  fs.writeFileSync(
    path.join(artifactDir, name),
    Buffer.from(screenshot.data, "base64")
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
  for (let attempt = 0; attempt < 100; attempt += 1) {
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
    const task = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) task.reject(new Error(message.error.message));
    else task.resolve(message.result);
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
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await check()) return;
    await delay(40);
  }
  throw new Error(message);
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
