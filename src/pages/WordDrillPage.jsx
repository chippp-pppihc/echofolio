import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  Check,
  CheckCircle2,
  Download,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  X
} from "lucide-react";
import { AppContext } from "../App";
import FolioFrame from "../components/FolioFrame";
import { api } from "../lib/api";
import { HIGHLIGHT_COLORS } from "../lib/highlightColors";
import { speakText } from "../lib/speech";

const emptyFolderSets = { reading: [], manual: [] };

function applyColorCounts(folders, colorFilter) {
  if (colorFilter === "all") return folders;
  return folders.map((folder) => {
    const counts = folder.colorCounts?.[colorFilter];
    return {
      ...folder,
      learningCount: counts?.learningCount || 0,
      totalCount: counts?.totalCount || 0
    };
  });
}

export default function WordDrillPage() {
  const { showNotice } = useContext(AppContext);
  const [folderSets, setFolderSets] = useState(emptyFolderSets);
  const [collection, setCollection] = useState("reading");
  const [colorFilter, setColorFilter] = useState("all");
  const [selectedFolderId, setSelectedFolderId] = useState("");
  const [session, setSession] = useState(null);
  const [answers, setAnswers] = useState({});
  const [corrections, setCorrections] = useState({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [view, setView] = useState("select");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pendingTask, setPendingTask] = useState(null);
  const [showCompletion, setShowCompletion] = useState(false);
  const latestSessionRef = useRef(null);
  const latestAnswersRef = useRef({});
  const latestCorrectionsRef = useRef({});
  const latestElapsedRef = useRef(0);
  const answerInputRefs = useRef([]);
  const correctionInputRefs = useRef([]);

  const loadFolders = async () => {
    const [reading, manual] = await Promise.all([
      api.wordDrillFolders("reading"),
      api.wordDrillFolders("manual")
    ]);
    const next = {
      reading: reading.folders || [],
      manual: manual.folders || []
    };
    setFolderSets(next);
    return next;
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [nextFolders, activeSession] = await Promise.all([
          loadFolders(),
          api.wordDrillSession()
        ]);
        if (cancelled) return;
        if (activeSession) {
          setSession(activeSession);
          setAnswers(activeSession.answers || {});
          setCorrections(activeSession.corrections || {});
          setElapsedSeconds(activeSession.elapsedSeconds || 0);
          setCollection(activeSession.collection);
          setColorFilter(activeSession.colorFilter || "all");
          setSelectedFolderId(activeSession.folderId);
        } else {
          const first =
            nextFolders.reading.find((folder) => folder.learningCount > 0) ||
            nextFolders.manual.find((folder) => folder.learningCount > 0) ||
            nextFolders.reading[0] ||
            nextFolders.manual[0];
          if (first) {
            const source = nextFolders.reading.some(
              (folder) => folder.id === first.id
            )
              ? "reading"
              : "manual";
            setCollection(source);
            setSelectedFolderId(first.id);
          }
        }
      } catch (error) {
        if (!cancelled) showNotice(error.message, "error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    latestSessionRef.current = session;
    latestAnswersRef.current = answers;
    latestCorrectionsRef.current = corrections;
    latestElapsedRef.current = elapsedSeconds;
  }, [session, answers, corrections, elapsedSeconds]);

  useEffect(
    () => () => {
      const active = latestSessionRef.current;
      if (!active) return;
      fetch("/api/word-drill/session", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers: latestAnswersRef.current,
          corrections: latestCorrectionsRef.current,
          elapsedSeconds: latestElapsedRef.current
        }),
        keepalive: true
      }).catch(() => {});
    },
    []
  );

  useEffect(() => {
    if (!session) return undefined;
    const timer = window.setTimeout(() => {
      api.saveWordDrillProgress({ answers, corrections, elapsedSeconds }).catch(() => {});
    }, 520);
    return () => window.clearTimeout(timer);
  }, [answers, corrections, elapsedSeconds, session?.id, session?.round]);

  useEffect(() => {
    if (
      !timerRunning ||
      view !== "training" ||
      !session ||
      session.phase === "complete"
    ) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((current) => current + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [timerRunning, view, session?.id, session?.phase]);

  useEffect(() => {
    if (view !== "training" || session?.phase === "complete") {
      setTimerRunning(false);
    }
  }, [view, session?.phase]);

  const folders = useMemo(
    () => applyColorCounts(folderSets[collection] || [], colorFilter),
    [folderSets, collection, colorFilter]
  );
  const selectedFolder =
    folders.find((folder) => folder.id === selectedFolderId) || null;
  const resultMap = useMemo(
    () =>
      new Map(
        (session?.results || []).map((result) => [result.headword, result])
      ),
    [session?.results]
  );

  const chooseCollection = (nextCollection) => {
    setCollection(nextCollection);
    const options = applyColorCounts(
      folderSets[nextCollection] || [],
      colorFilter
    );
    const currentFolder = options.find(
      (folder) => folder.id === selectedFolderId
    );
    if (!currentFolder) {
      setSelectedFolderId(
        options.find((folder) => folder.learningCount > 0)?.id ||
          options[0]?.id ||
          ""
      );
    }
  };

  const requestStart = () => {
    if (!selectedFolder) {
      showNotice("Choose a folder", "error");
      return;
    }
    const sameTask =
      session?.collection === collection &&
      session?.folderId === selectedFolder.id &&
      (session?.colorFilter || "all") === colorFilter;
    if (sameTask) {
      setView("training");
      return;
    }
    if (!selectedFolder.learningCount) {
      showNotice(
        colorFilter === "all"
          ? "This folder has no Learning words"
          : "This folder has no Learning words in this color",
        "error"
      );
      return;
    }
    const task = {
      collection,
      folderId: selectedFolder.id,
      folderTitle: selectedFolder.title,
      colorFilter
    };
    if (session) {
      setPendingTask(task);
    } else {
      startTask(task);
    }
  };

  const startTask = async (task) => {
    setBusy(true);
    try {
      const next = await api.startWordDrill(
        task.collection,
        task.folderId,
        task.colorFilter
      );
      setSession(next);
      setAnswers(next.answers || {});
      setCorrections(next.corrections || {});
      setElapsedSeconds(next.elapsedSeconds || 0);
      setCollection(next.collection);
      setColorFilter(next.colorFilter || "all");
      setSelectedFolderId(next.folderId);
      setPendingTask(null);
      setShowCompletion(false);
      setView("training");
      showNotice("Word drill started");
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const resetTask = async () => {
    if (!session) return;
    setBusy(true);
    setTimerRunning(false);
    try {
      const next = await api.startWordDrill(
        session.collection,
        session.folderId,
        session.colorFilter || "all"
      );
      setSession(next);
      setAnswers(next.answers || {});
      setCorrections(next.corrections || {});
      setElapsedSeconds(next.elapsedSeconds || 0);
      setPendingTask(null);
      setShowCompletion(false);
      await loadFolders();
      showNotice("Word drill reset");
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const changeAnswer = (headword, value) => {
    setAnswers((current) => ({ ...current, [headword]: value }));
  };

  const changeCorrection = (headword, value) => {
    setCorrections((current) => ({ ...current, [headword]: value }));
  };

  const focusNextAnswer = (event, index) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    answerInputRefs.current[index + 1]?.focus();
  };

  const focusNextCorrection = (event, index) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const nextInput = correctionInputRefs.current
      .slice(index + 1)
      .find(Boolean);
    nextInput?.focus();
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!session || session.phase !== "input") return;
    setBusy(true);
    try {
      await api.saveWordDrillProgress({ answers, corrections, elapsedSeconds });
      const next = await api.submitWordDrill();
      setSession(next);
      setAnswers(next.answers || {});
      setCorrections(next.corrections || {});
      setShowCompletion(next.phase === "complete");
      showNotice(
        next.phase === "complete"
          ? "All words are correct"
          : `${next.errorCount} words need another round`
      );
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const nextRound = async () => {
    setBusy(true);
    try {
      const next = await api.nextWordDrillRound();
      setSession(next);
      setAnswers(next.answers || {});
      setCorrections(next.corrections || {});
      setShowCompletion(false);
      showNotice(`Round ${next.round}`);
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const masterCorrect = async () => {
    setBusy(true);
    try {
      const next = await api.masterCorrectWordDrillWords();
      setSession(next);
      await loadFolders();
      showNotice("Correct words moved to Learned");
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const toggleWordState = async (word) => {
    setBusy(true);
    try {
      const next = await api.setWordDrillState(
        word.headword,
        word.state === "mastered" ? "learning" : "mastered"
      );
      setSession(next);
      await loadFolders();
      showNotice(
        word.state === "mastered" ? "Moved to Learning" : "Marked Learned"
      );
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const playWord = (headword) => {
    try {
      speakText(headword, {
        locale: "en-US",
        rate: 0.82,
        onError: () => showNotice("Audio unavailable", "error")
      });
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  const downloadWorksheet = async () => {
    setExporting(true);
    try {
      const { blob, fileName } = await api.downloadWordDrillWorksheet();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showNotice("Worksheet downloaded");
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setExporting(false);
    }
  };

  const correctCanMove = (session?.results || []).some((result) => {
    const word = session?.words.find((item) => item.headword === result.headword);
    return result.correct && word?.state !== "mastered";
  });

  const selectedIsCurrent =
    session?.collection === collection &&
    session?.folderId === selectedFolder?.id &&
    (session?.colorFilter || "all") === colorFilter;
  const trainingVisible = view === "training" && Boolean(session);
  const formattedTime = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, "0")}:${String(
    elapsedSeconds % 60
  ).padStart(2, "0")}`;
  const resetTimer = () => {
    setTimerRunning(false);
    setElapsedSeconds(0);
  };

  const openSelection = async () => {
    setTimerRunning(false);
    setView("select");
    setLoading(true);
    try {
      await loadFolders();
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <FolioFrame variant={trainingVisible ? "word-drill-training" : "word-drill"}>
      {trainingVisible ? (
        <main className="word-drill-training-page page-enter">
          {createPortal(
            <aside className="word-drill-tool-rail" aria-label="Training controls">
              <section className="word-drill-timer-card">
                <span>TIME</span>
                <strong>{formattedTime}</strong>
                <button
                  type="button"
                  className="word-drill-timer-toggle"
                  onClick={() => setTimerRunning((current) => !current)}
                  disabled={session.phase === "complete"}
                  aria-label={timerRunning ? "Pause timer" : "Start timer"}
                  title={timerRunning ? "Pause" : "Start"}
                >
                  {timerRunning ? <Pause size={15} /> : <Play size={15} />}
                </button>
                <button
                  type="button"
                  className="word-drill-timer-reset"
                  onClick={resetTimer}
                  disabled={elapsedSeconds === 0}
                  aria-label="Reset timer"
                  title="Reset"
                >
                  <RotateCcw size={13} />
                </button>
              </section>
              {session.phase === "input" ? (
                <button
                  type="submit"
                  form="word-drill-form"
                  className="word-drill-tool-action"
                  disabled={busy}
                >
                  {busy ? <LoaderCircle className="spin" size={17} /> : <Check size={17} />}
                  <span>Submit</span>
                </button>
              ) : session.phase === "review" ? (
                <>
                  {correctCanMove && (
                    <button
                      type="button"
                      className="word-drill-tool-action word-drill-master-correct"
                      onClick={masterCorrect}
                      disabled={busy}
                    >
                      <Check size={17} />
                      <span>Learned</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="word-drill-tool-action"
                    onClick={nextRound}
                    disabled={busy}
                  >
                    <ArrowRight size={18} />
                    <span>Next</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="word-drill-tool-action"
                  onClick={openSelection}
                  disabled={busy}
                >
                  <ArrowLeft size={18} />
                  <span>Folders</span>
                </button>
              )}
            </aside>,
            document.body
          )}

          <header className="word-drill-training-topbar">
            <button
              type="button"
              className="word-drill-back"
              onClick={openSelection}
              aria-label="Interrupt training and return to folders"
              title="Back to folders"
            >
              <ArrowLeft size={18} />
              <span>Folders</span>
            </button>
            <div>
              <h1>{session.folderTitle}</h1>
              <span>ROUND {String(session.round).padStart(2, "0")}</span>
              <button
                type="button"
                className="word-drill-task-reset"
                onClick={resetTask}
                disabled={busy}
                aria-label="Reset this drill"
                title="Reset drill"
              >
                <RotateCcw size={14} />
              </button>
            </div>
            <div className="word-drill-score">
              {session.phase === "input" ? (
                <strong>{session.words.length} words</strong>
              ) : (
                <>
                  <span>{session.correctCount} correct</span>
                  <span>{session.errorCount} errors</span>
                </>
              )}
              <button
                type="button"
                className="word-drill-download"
                onClick={downloadWorksheet}
                disabled={exporting}
                aria-label="Download printable word worksheet"
                title="Download worksheet"
              >
                {exporting ? (
                  <LoaderCircle className="spin" size={18} />
                ) : (
                  <Download size={19} />
                )}
              </button>
            </div>
          </header>

          <form id="word-drill-form" className="word-drill-training-sheet" onSubmit={submit}>
            <div className="word-drill-columns" aria-hidden="true">
              <span>Meaning</span>
              <span>Spelling</span>
              <span>Correction</span>
              <span>Retry</span>
              <span>Status</span>
            </div>

            <div className="word-drill-rows">
              {session.words.map((word, index) => {
                const result = resultMap.get(word.headword);
                const reviewed = session.phase !== "input";
                return (
                  <article
                    className={`word-drill-row ${
                      result?.correct
                        ? "is-correct"
                        : reviewed
                          ? "is-error"
                          : ""
                    }`}
                    key={word.headword}
                  >
                    <div className="word-drill-prompt">
                      <span className="word-drill-number">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <strong>{word.meaning}</strong>
                      <button
                        type="button"
                        onClick={() => playWord(word.headword)}
                        aria-label={`Play word ${index + 1}`}
                        title="Play word"
                      >
                        <Volume2 size={16} />
                      </button>
                    </div>

                    <label className="word-drill-answer">
                      <span className="sr-only">Spell word {index + 1}</span>
                      <input
                        ref={(node) => {
                          answerInputRefs.current[index] = node;
                        }}
                        value={answers[word.headword] || ""}
                        onChange={(event) =>
                          changeAnswer(word.headword, event.target.value)
                        }
                        onKeyDown={(event) => focusNextAnswer(event, index)}
                        disabled={reviewed || busy}
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        aria-invalid={result ? !result.correct : undefined}
                      />
                    </label>

                    <div className="word-drill-correction">
                      {reviewed &&
                        (result?.correct ? (
                          <CheckCircle2 size={19} />
                        ) : (
                          <strong>{word.headword}</strong>
                        ))}
                    </div>

                    <label className="word-drill-retry">
                      <span className="sr-only">Retry word {index + 1}</span>
                      {reviewed && !result?.correct && (
                        <input
                          ref={(node) => {
                            correctionInputRefs.current[index] = node;
                          }}
                          value={corrections[word.headword] || ""}
                          onChange={(event) =>
                            changeCorrection(word.headword, event.target.value)
                          }
                          onKeyDown={(event) => focusNextCorrection(event, index)}
                          className={
                            corrections[word.headword]?.trim().toLocaleLowerCase("en") ===
                            word.headword.toLocaleLowerCase("en")
                              ? "is-correct"
                              : ""
                          }
                          disabled={busy}
                          autoComplete="off"
                          autoCapitalize="none"
                          spellCheck={false}
                        />
                      )}
                    </label>

                    <div className="word-drill-state">
                      <button
                        type="button"
                        className={word.state === "mastered" ? "is-learned" : ""}
                        onClick={() => toggleWordState(word)}
                        disabled={busy}
                        aria-label={
                          word.state === "mastered"
                            ? `Move ${word.headword} to Learning`
                            : `Mark ${word.headword} Learned`
                        }
                      >
                        <span className="word-drill-state-dot" aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

          </form>
        </main>
      ) : (
        <div className="word-drill-page word-drill-selection page-enter">
          <aside className="word-drill-setup">
            <header className="word-drill-title">
              <h1>Word Drill</h1>
            </header>

            <div className="word-drill-source" aria-label="Vocabulary source">
              <button
                type="button"
                className={collection === "reading" ? "is-active" : ""}
                onClick={() => chooseCollection("reading")}
              >
                From Text
              </button>
              <button
                type="button"
                className={collection === "manual" ? "is-active" : ""}
                onClick={() => chooseCollection("manual")}
              >
                My Words
              </button>
            </div>

            <div className="word-drill-folder-list" aria-label="Choose a folder">
              {loading ? (
                <div className="word-drill-loading">
                  <LoaderCircle className="spin" size={21} />
                  <span>Loading</span>
                </div>
              ) : folders.length ? (
                folders.map((folder, index) => (
                  <button
                    type="button"
                    className={`word-drill-folder ${
                      folder.id === selectedFolderId ? "is-active" : ""
                    }`}
                    key={folder.id}
                    onClick={() => setSelectedFolderId(folder.id)}
                  >
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <strong title={folder.title}>{folder.title}</strong>
                    <small>{folder.learningCount}</small>
                  </button>
                ))
              ) : (
                <div className="word-drill-empty-folders">
                  <BookOpenText size={25} />
                  <span>No folders</span>
                </div>
              )}
            </div>
          </aside>

          <section className="word-drill-workspace word-drill-preview">
            {selectedFolder ? (
              <div className="word-drill-file-card">
                <span>{collection === "reading" ? "FROM TEXT" : "MY WORDS"}</span>
                <h2>{selectedFolder.title}</h2>
                <dl>
                  <div>
                    <dt>Learning</dt>
                    <dd>{selectedFolder.learningCount}</dd>
                  </div>
                  <div>
                    <dt>Total words</dt>
                    <dd>{selectedFolder.totalCount ?? selectedFolder.wordCount ?? selectedFolder.learningCount}</dd>
                  </div>
                  <div>
                    <dt>Saved round</dt>
                    <dd>{selectedIsCurrent ? String(session.round).padStart(2, "0") : "0"}</dd>
                  </div>
                </dl>
                <div className="word-drill-file-actions">
                  <div
                    className="word-drill-color-filter"
                    aria-label="Choose word color"
                  >
                    <button
                      type="button"
                      className={`word-drill-color-filter__swatch word-drill-color-filter__swatch--all ${
                        colorFilter === "all" ? "is-active" : ""
                      }`}
                      onClick={() => setColorFilter("all")}
                      aria-label="Use all colors"
                      aria-pressed={colorFilter === "all"}
                      title="All colors"
                    >
                      {colorFilter === "all" && <Check size={12} />}
                    </button>
                    {HIGHLIGHT_COLORS.map((color) => (
                      <button
                        type="button"
                        className={`word-drill-color-filter__swatch highlight--${color.id} ${
                          colorFilter === color.id ? "is-active" : ""
                        }`}
                        key={color.id}
                        onClick={() => setColorFilter(color.id)}
                        aria-label={`Use ${color.label.toLowerCase()} words`}
                        aria-pressed={colorFilter === color.id}
                        title={color.label}
                      >
                        {colorFilter === color.id && <Check size={12} />}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="word-drill-enter"
                    onClick={requestStart}
                    disabled={busy || loading}
                    aria-label={selectedIsCurrent ? "Continue training" : "Start training"}
                    title={selectedIsCurrent ? "Continue" : "Start"}
                  >
                    {busy ? <LoaderCircle className="spin" size={20} /> : <ArrowRight size={23} />}
                  </button>
                </div>
              </div>
            ) : (
              <div className="word-drill-welcome">
                <BookOpenText size={35} />
                <h2>Choose a folder</h2>
              </div>
            )}
          </section>
        </div>
      )}

      {pendingTask &&
        createPortal(
          <div className="word-drill-dialog-backdrop" role="presentation">
            <section
              className="word-drill-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="word-drill-dialog-title"
            >
              <button
                type="button"
                className="word-drill-dialog__close"
                onClick={() => setPendingTask(null)}
                aria-label="Close"
              >
                <X size={17} />
              </button>
              <span>NEW TASK</span>
              <h2 id="word-drill-dialog-title">Replace the current drill?</h2>
              <p>Your saved progress will be replaced by {pendingTask.folderTitle}.</p>
              <div>
                <button type="button" onClick={() => setPendingTask(null)}>
                  Keep current
                </button>
                <button
                  type="button"
                  className="is-primary"
                  onClick={() => startTask(pendingTask)}
                  disabled={busy}
                >
                  Start new task
                </button>
              </div>
            </section>
          </div>,
          document.body
        )}

      {showCompletion &&
        createPortal(
          <div className="word-drill-dialog-backdrop" role="presentation">
            <section
              className="word-drill-dialog word-drill-dialog--complete"
              role="dialog"
              aria-modal="true"
              aria-labelledby="word-drill-complete-title"
            >
              <div className="word-drill-confetti" aria-hidden="true">
                {Array.from({ length: 12 }, (_, index) => (
                  <i key={index} />
                ))}
              </div>
              <button
                type="button"
                className="word-drill-dialog__close"
                onClick={() => setShowCompletion(false)}
                aria-label="Close completion message"
              >
                <X size={17} />
              </button>
              <span>DRILL COMPLETE</span>
              <h2 id="word-drill-complete-title">Congratulations!</h2>
              <div className="word-drill-complete-actions">
                <button
                  type="button"
                  onClick={() => {
                    setShowCompletion(false);
                    resetTask();
                  }}
                  disabled={busy}
                >
                  Practice again
                </button>
                <button
                  type="button"
                  className="is-primary"
                  onClick={() => {
                    setShowCompletion(false);
                    openSelection();
                  }}
                >
                  Done
                </button>
              </div>
            </section>
          </div>,
          document.body
        )}
    </FolioFrame>
  );
}
