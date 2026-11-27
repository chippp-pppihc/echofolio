import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Languages,
  LoaderCircle,
  Pause,
  PencilLine,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Volume2,
  X
} from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { AppContext } from "../App";
import FolioFrame from "../components/FolioFrame";
import { api } from "../lib/api";
import {
  DEFAULT_HIGHLIGHT_COLOR,
  HIGHLIGHT_COLORS,
  normalizeHighlightColor
} from "../lib/highlightColors";
import {
  createTextTimeline,
  playbackPosition,
  playbackProgress,
  resumeSlice
} from "../lib/playback";
import { cancelSpeech, speakText } from "../lib/speech";

export default function StudyPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const [passage, setPassage] = useState(null);
  const [showTranslation, setShowTranslation] = useState(() =>
    readTranslationVisibility(id)
  );
  const [fullPlayback, setFullPlayback] = useState("idle");
  const [fullIndex, setFullIndex] = useState(0);
  const [fullCharIndex, setFullCharIndex] = useState(0);
  const [fullProgress, setFullProgress] = useState(0);
  const [singleIndex, setSingleIndex] = useState(-1);
  const [rate, setRate] = useState(0.9);
  const [locale, setLocale] = useState("en-US");
  const [selected, setSelected] = useState(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [savingTitle, setSavingTitle] = useState(false);
  const [locatedSentenceId, setLocatedSentenceId] = useState(null);
  const [studyWords, setStudyWords] = useState(() => new Map());
  const { showNotice } = useContext(AppContext);
  const speechSession = useRef(0);
  const speechMode = useRef(null);
  const checkpoint = useRef({ sentenceIndex: 0, charIndex: 0 });
  const seeking = useRef(false);
  const seekWasPlaying = useRef(false);
  const locationTimer = useRef(null);

  useEffect(() => {
    setShowTranslation(readTranslationVisibility(id));
    Promise.all([api.passage(id), api.settings(), api.vocabulary()])
      .then(([data, settings, studyWords]) => {
        setPassage(data);
        setTitleDraft(data.title);
        setRate(Number(settings.defaultRate || 0.9));
        setLocale(settings.defaultVoiceLocale || "en-US");
        setStudyWords(
          new Map(
            studyWords.map((word) => [
              normalizeHighlightWord(word.headword),
              normalizeHighlightColor(word.highlightColor)
            ])
          )
        );
        api.saveProgress(data.id).catch(() => {});
      })
      .catch((error) => showNotice(error.message, "error"));
    return () => {
      speechSession.current += 1;
      speechMode.current = null;
      window.clearTimeout(locationTimer.current);
      cancelSpeech();
    };
  }, [id]);

  const toggleTranslation = () => {
    setShowTranslation((current) => {
      const next = !current;
      try {
        window.sessionStorage.setItem(translationVisibilityKey(id), String(next));
      } catch {
        // Keep the in-memory preference when browser storage is unavailable.
      }
      return next;
    });
  };

  const sentences = useMemo(() => {
    if (!passage) return [];
    return passage.segments.flatMap((segment, segmentIndex) =>
      segment.sentences.map((sentence) => ({
        ...sentence,
        speaker: segment.speaker,
        segmentIndex
      }))
    );
  }, [passage]);

  const timeline = useMemo(() => createTextTimeline(sentences), [sentences]);

  const scrollToSentence = (sentenceId) => {
    if (!sentenceId) return;
    const element = document.getElementById(`sentence-${sentenceId}`);
    if (!element) return;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    setLocatedSentenceId(sentenceId);
    window.clearTimeout(locationTimer.current);
    locationTimer.current = window.setTimeout(
      () => setLocatedSentenceId(null),
      1800
    );
  };

  useEffect(() => {
    if (!passage) return;
    const target =
      searchParams.get("bookmark") === "1"
        ? passage.progress?.bookmarkSentenceId
        : searchParams.get("resume") === "1"
          ? passage.progress?.lastSentenceId
          : null;
    if (!target) return;
    const timer = window.setTimeout(() => scrollToSentence(target), 120);
    return () => window.clearTimeout(timer);
  }, [passage?.id]);

  useEffect(() => {
    if (!passage || !sentences.length) return;
    let observer;
    let saveTimer;
    const startTimer = window.setTimeout(() => {
      observer = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((entry) => entry.isIntersecting)
            .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
          const sentenceId = visible[0]?.target?.dataset?.sentenceId;
          if (!sentenceId) return;
          window.clearTimeout(saveTimer);
          saveTimer = window.setTimeout(
            () => api.saveProgress(id, sentenceId).catch(() => {}),
            260
          );
        },
        {
          rootMargin: "-28% 0px -45%",
          threshold: [0.15, 0.45, 0.75]
        }
      );
      document
        .querySelectorAll("[data-sentence-id]")
        .forEach((element) => observer.observe(element));
    }, 700);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(saveTimer);
      observer?.disconnect();
    };
  }, [passage?.id, sentences.length]);

  const setFullCheckpoint = (sentenceIndex, charIndex = 0) => {
    checkpoint.current = { sentenceIndex, charIndex };
    setFullIndex(sentenceIndex);
    setFullCharIndex(charIndex);
    setFullProgress(playbackProgress(timeline, sentenceIndex, charIndex));
  };

  const finishFullPlayback = (session) => {
    if (session !== speechSession.current) return;
    const lastIndex = Math.max(0, sentences.length - 1);
    const lastLength = timeline.lengths[lastIndex] || 0;
    speechMode.current = null;
    checkpoint.current = { sentenceIndex: 0, charIndex: 0 };
    setFullPlayback("finished");
    setFullIndex(lastIndex);
    setFullCharIndex(lastLength);
    setFullProgress(1);
  };

  const speakFullSentence = (index, charIndex = 0, session) => {
    const sentence = sentences[index];
    if (!sentence) {
      finishFullPlayback(session);
      return;
    }
    const resume = resumeSlice(sentence.english, charIndex);
    if (!resume.text) {
      if (index + 1 < sentences.length) {
        speakFullSentence(index + 1, 0, session);
      } else {
        finishFullPlayback(session);
      }
      return;
    }

    speechMode.current = "full";
    setSingleIndex(-1);
    setFullPlayback("playing");
    setFullCheckpoint(index, resume.charIndex);
    api.saveProgress(id, sentence.id).catch(() => {});
    window.speechSynthesis?.resume?.();
    cancelSpeech();
    try {
      speakText(resume.text, {
        locale,
        rate,
        voiceIndex: sentence.segmentIndex,
        onBoundary: (event) => {
          if (
            session !== speechSession.current ||
            speechMode.current !== "full" ||
            typeof event.charIndex !== "number"
          ) {
            return;
          }
          const absoluteCharIndex = Math.min(
            sentence.english.length,
            resume.charIndex + event.charIndex
          );
          setFullCheckpoint(index, absoluteCharIndex);
        },
        onEnd: () => {
          if (
            session !== speechSession.current ||
            speechMode.current !== "full"
          ) return;
          if (index + 1 < sentences.length) {
            speakFullSentence(index + 1, 0, session);
          } else {
            finishFullPlayback(session);
          }
        }
      });
    } catch (error) {
      speechMode.current = null;
      setFullPlayback("interrupted");
      showNotice(error.message, "error");
    }
  };

  const launchFullPlayback = (position) => {
    const session = ++speechSession.current;
    window.speechSynthesis?.resume?.();
    cancelSpeech();
    setSingleIndex(-1);
    speakFullSentence(
      position.sentenceIndex,
      position.charIndex,
      session
    );
  };

  const startFullPlayback = ({ restart = false } = {}) => {
    if (!sentences.length) return;
    if (
      !restart &&
      fullPlayback === "paused" &&
      speechMode.current === "full"
    ) {
      window.speechSynthesis.resume();
      setFullPlayback("playing");
      return;
    }
    const position =
      restart || fullPlayback === "finished"
        ? { sentenceIndex: 0, charIndex: 0 }
        : checkpoint.current;
    if (restart || fullPlayback === "finished") {
      setFullCheckpoint(0, 0);
    }
    launchFullPlayback(position);
  };

  const toggleFullPlayback = () => {
    if (fullPlayback === "playing" && speechMode.current === "full") {
      window.speechSynthesis.pause();
      setFullPlayback("paused");
    } else {
      startFullPlayback();
    }
  };

  const playSingleSentence = (index) => {
    const sentence = sentences[index];
    if (!sentence) return;
    api.saveProgress(id, sentence.id).catch(() => {});
    const session = ++speechSession.current;
    window.speechSynthesis?.resume?.();
    cancelSpeech();
    speechMode.current = "single";
    setSingleIndex(index);
    setFullPlayback((current) =>
      current === "playing" || current === "paused" ? "interrupted" : current
    );
    try {
      speakText(sentence.english, {
        locale,
        rate,
        voiceIndex: sentence.segmentIndex,
        onEnd: () => {
          if (
            session === speechSession.current &&
            speechMode.current === "single"
          ) {
            speechMode.current = null;
            setSingleIndex(-1);
          }
        }
      });
    } catch (error) {
      speechMode.current = null;
      setSingleIndex(-1);
      showNotice(error.message, "error");
    }
  };

  const jumpFullPlayback = (index) => {
    if (!sentences.length) return;
    const sentenceIndex = Math.min(
      sentences.length - 1,
      Math.max(0, index)
    );
    setFullCheckpoint(sentenceIndex, 0);
    launchFullPlayback({ sentenceIndex, charIndex: 0 });
  };

  const beginSeek = () => {
    if (seeking.current) return;
    seeking.current = true;
    seekWasPlaying.current =
      fullPlayback === "playing" && speechMode.current === "full";
    speechSession.current += 1;
    window.speechSynthesis?.resume?.();
    cancelSpeech();
    speechMode.current = null;
    setSingleIndex(-1);
    setFullPlayback("interrupted");
  };

  const previewSeek = (event) => {
    setFullProgress(Number(event.target.value) / 1000);
  };

  const commitSeek = (value) => {
    seeking.current = false;
    const progress = Math.min(1, Math.max(0, Number(value) / 1000));
    if (progress >= 0.999) {
      const lastIndex = Math.max(0, sentences.length - 1);
      checkpoint.current = { sentenceIndex: 0, charIndex: 0 };
      setFullIndex(lastIndex);
      setFullCharIndex(timeline.lengths[lastIndex] || 0);
      setFullProgress(1);
      setFullPlayback("finished");
      return;
    }
    const rawPosition = playbackPosition(timeline, progress);
    const normalized = resumeSlice(
      sentences[rawPosition.sentenceIndex]?.english,
      rawPosition.charIndex
    );
    const position = {
      sentenceIndex: rawPosition.sentenceIndex,
      charIndex: normalized.charIndex
    };
    setFullCheckpoint(position.sentenceIndex, position.charIndex);
    setFullPlayback("interrupted");
    if (seekWasPlaying.current) launchFullPlayback(position);
  };

  const playingAll =
    fullPlayback === "playing" || fullPlayback === "paused";
  const paused = fullPlayback === "paused";
  const activeIndex = fullIndex;
  const cassetteSpinning =
    fullPlayback === "playing" || singleIndex >= 0;

  const chooseWord = async (word, sentence) => {
    setSelected({
      word,
      sentence,
      loading: true
    });
    try {
      const entry = await api.dictionary(word);
      setSelected({ word, sentence, entry, loading: false });
    } catch (error) {
      showNotice(error.message, "error");
      setSelected(null);
    }
  };

  const toggleBookmark = async (sentenceId) => {
    const bookmarked =
      passage.progress?.bookmarkSentenceId === sentenceId;
    try {
      const updated = await api.saveBookmark(
        passage.id,
        bookmarked ? null : sentenceId
      );
      setPassage(updated);
      showNotice(bookmarked ? "Bookmark removed" : "Bookmarked");
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  const updateStudyWordHighlight = (
    word,
    saved,
    highlightColor = DEFAULT_HIGHLIGHT_COLOR
  ) => {
    const normalized = normalizeHighlightWord(word);
    setStudyWords((current) => {
      const next = new Map(current);
      if (saved) next.set(normalized, normalizeHighlightColor(highlightColor));
      else next.delete(normalized);
      return next;
    });
  };

  const saveTitle = async () => {
    const title = titleDraft.trim();
    if (!title) {
      showNotice("Title is required", "error");
      return;
    }
    if (title === passage.title) {
      setEditingTitle(false);
      return;
    }
    setSavingTitle(true);
    try {
      const updated = await api.renamePassage(passage.id, title);
      setPassage(updated);
      setTitleDraft(updated.title);
      setEditingTitle(false);
      showNotice("Title updated");
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setSavingTitle(false);
    }
  };

  const cancelTitleEdit = () => {
    setTitleDraft(passage.title);
    setEditingTitle(false);
  };

  if (!passage) {
    return (
      <div className="page-loading">
        <LoaderCircle size={25} className="spin" />
        <span>Loading</span>
      </div>
    );
  }

  return (
    <FolioFrame variant="study">
    <div className={`study-page ${selected ? "has-drawer" : ""}`}>
      <div className="study-topbar">
        <Link to="/library" className="back-link">
          <ArrowLeft size={16} />
          Library
        </Link>
        <div className="study-title">
          {editingTitle ? (
            <div className="study-title-editor">
              <input
                value={titleDraft}
                onChange={(event) => setTitleDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveTitle();
                  if (event.key === "Escape") cancelTitleEdit();
                }}
                maxLength={120}
                aria-label="Title"
                autoFocus
              />
              <button
                className="study-title-confirm"
                onClick={saveTitle}
                disabled={savingTitle}
                aria-label="Save title"
              >
                {savingTitle ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Check size={15} />
                )}
              </button>
              <button
                className="study-title-cancel"
                onClick={cancelTitleEdit}
                disabled={savingTitle}
                aria-label="Cancel"
              >
                <X size={15} />
              </button>
            </div>
          ) : (
            <div className="study-title-display">
              <h1>{passage.title}</h1>
              <button
                onClick={() => setEditingTitle(true)}
                aria-label="Edit title"
                title="Edit title"
              >
                <PencilLine size={14} />
              </button>
            </div>
          )}
        </div>
        <div className="study-actions">
          <button
            className={`toggle-button ${showTranslation ? "is-active" : ""}`}
            onClick={toggleTranslation}
            aria-pressed={showTranslation}
          >
            <Languages size={16} />
            Translation
          </button>
          {passage.progress?.bookmarkSentenceId && (
            <button
              className="toggle-button study-bookmark-jump"
              onClick={() =>
                scrollToSentence(passage.progress.bookmarkSentenceId)
              }
            >
              <Bookmark size={16} fill="currentColor" />
              Bookmark
            </button>
          )}
          <Link
            className="button button--quiet"
            to={`/import?passage=${passage.id}`}
          >
            <PencilLine size={16} />
            Review
          </Link>
        </div>
      </div>

      <div className="study-layout">
        <article className="listening-sheet">
          {passage.segments.map((segment, segmentIndex) => (
            <section className="study-segment" key={segment.id}>
              {segment.speaker && (
                <div className="speaker-label">{segment.speaker}</div>
              )}
              {segment.sentences.map((sentence) => {
                const globalIndex = sentences.findIndex(
                  (item) => item.id === sentence.id
                );
                const fullActive =
                  singleIndex < 0 &&
                  globalIndex === fullIndex &&
                  (fullPlayback === "playing" || fullPlayback === "paused");
                const singleActive = globalIndex === singleIndex;
                const active = fullActive || singleActive;
                const bookmarked =
                  passage.progress?.bookmarkSentenceId === sentence.id;
                return (
                  <div
                    className={`sentence-row ${
                      active ? "is-playing" : ""
                    } ${singleActive ? "is-single-playing" : ""} ${
                      bookmarked ? "has-bookmark" : ""
                    } ${
                      locatedSentenceId === sentence.id ? "is-located" : ""
                    } ${
                      sentence.uncertain ? "is-uncertain" : ""
                    }`}
                    key={sentence.id}
                    id={`sentence-${sentence.id}`}
                    data-sentence-id={sentence.id}
                  >
                    <button
                      className={`sentence-bookmark ${
                        bookmarked ? "is-active" : ""
                      }`}
                      onClick={() => toggleBookmark(sentence.id)}
                      aria-label={bookmarked ? "Remove bookmark" : "Bookmark"}
                      title={bookmarked ? "Remove bookmark" : "Bookmark"}
                    >
                      <Bookmark
                        size={16}
                        fill={bookmarked ? "currentColor" : "none"}
                      />
                    </button>
                    <div className="proof-rail">
                      <button
                        className="sentence-play"
                        onClick={() => playSingleSentence(globalIndex)}
                        aria-label={`Play sentence ${globalIndex + 1}`}
                      >
                        {active ? (
                          <Volume2 size={16} />
                        ) : (
                          <span>{String(globalIndex + 1).padStart(2, "0")}</span>
                        )}
                      </button>
                      <i />
                    </div>
                    <div className="sentence-content">
                      <p className="english-sentence">
                        <WordTokens
                          text={sentence.english}
                          studyWords={studyWords}
                          onWord={(word) => chooseWord(word, sentence)}
                        />
                      </p>
                      {(showTranslation || active) &&
                        (sentence.chinese ? (
                          <p className="chinese-sentence">
                            {sentence.chinese}
                          </p>
                        ) : (
                          <span className="translation-note translation-note--missing">
                            No translation
                          </span>
                        ))}
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
        </article>

        <div
          className={`study-side-desk ${
            selected ? "has-word-drawer" : ""
          }`}
        >
          {selected ? (
            <>
              <span className="word-drawer-tape" aria-hidden="true" />
              <WordDrawer
                selected={selected}
                locale={locale}
                rate={rate}
                onClose={() => setSelected(null)}
                onUpdate={setSelected}
                onStudyChange={updateStudyWordHighlight}
                showNotice={showNotice}
              />
            </>
          ) : null}

          <div
            className={`record-player ${
              cassetteSpinning ? "is-spinning" : ""
            }`}
            aria-hidden="true"
          >
            <div className="vinyl-record">
              <i className="vinyl-groove vinyl-groove--outer" />
              <i className="vinyl-groove vinyl-groove--inner" />
              <span className="vinyl-label">
                <i />
              </span>
            </div>
            <span className="record-caption">LISTEN</span>
          </div>

          <div className="player-dock">
        <div className="player-dock__identity">
          <div>
            <strong>
              {String(activeIndex + 1).padStart(2, "0")} /{" "}
              {String(sentences.length).padStart(2, "0")}
            </strong>
          </div>
        </div>
        <div className="player-progress">
          <span>START</span>
          <input
            type="range"
            min="0"
            max="1000"
            step="1"
            value={Math.round(fullProgress * 1000)}
            onPointerDown={beginSeek}
            onPointerUp={(event) => commitSeek(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (
                ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              ) {
                beginSeek();
              }
            }}
            onKeyUp={(event) => commitSeek(event.currentTarget.value)}
            onChange={previewSeek}
            aria-label="Playback progress"
            aria-valuetext={`Sentence ${activeIndex + 1} of ${sentences.length}`}
            style={{ "--playback-progress": `${fullProgress * 100}%` }}
          />
          <span>{Math.round(fullProgress * 100)}%</span>
        </div>
        <div className="player-controls">
          <button
            className="icon-button"
            onClick={() => jumpFullPlayback(Math.max(0, activeIndex - 1))}
            disabled={activeIndex <= 0}
            aria-label="Previous sentence"
          >
            <ChevronLeft size={20} />
          </button>
          {playingAll ? (
            <>
              <button
                className="player-main-button"
                onClick={toggleFullPlayback}
                aria-label={paused ? "Resume" : "Pause"}
              >
                {paused ? <Play size={20} /> : <Pause size={20} />}
              </button>
              <button
                className="icon-button"
                onClick={() => startFullPlayback({ restart: true })}
                aria-label="Restart"
              >
                <RotateCcw size={17} />
              </button>
            </>
          ) : (
            <>
              <button
                className="player-main-button"
                onClick={() => startFullPlayback()}
                aria-label="Play all"
              >
                <Play size={20} fill="currentColor" />
              </button>
              <button
                className="icon-button"
                onClick={() => startFullPlayback({ restart: true })}
                aria-label="Restart"
              >
                <RotateCcw size={17} />
              </button>
            </>
          )}
          <button
            className="icon-button"
            onClick={() =>
              jumpFullPlayback(
                Math.min(sentences.length - 1, activeIndex + 1)
              )
            }
            disabled={activeIndex >= sentences.length - 1}
            aria-label="Next sentence"
          >
            <ChevronRight size={20} />
          </button>
        </div>
        <div className="player-options">
          <label>
            <Gauge size={15} />
            <span className="player-option-value">{rate}×</span>
            <select
              value={rate}
              onChange={(event) => setRate(Number(event.target.value))}
              aria-label="Speed"
            >
              {[0.75, 0.9, 1, 1.1, 1.25].map((value) => (
                <option value={value} key={value}>
                  {value}×
                </option>
              ))}
            </select>
          </label>
          <label>
            <Volume2 size={15} />
            <span className="player-option-value">
              {locale === "en-GB" ? "UK" : "US"}
            </span>
            <select
              value={locale}
              onChange={(event) => setLocale(event.target.value)}
              aria-label="Accent"
            >
              <option value="en-US">US</option>
              <option value="en-GB">UK</option>
            </select>
          </label>
        </div>
          </div>
        </div>
      </div>
    </div>
    </FolioFrame>
  );
}

function translationVisibilityKey(passageId) {
  return `echofolio:study:${passageId}:translation`;
}

function readTranslationVisibility(passageId) {
  try {
    return window.sessionStorage.getItem(translationVisibilityKey(passageId)) === "true";
  } catch {
    return false;
  }
}

function WordTokens({ text, studyWords, onWord }) {
  return String(text)
    .split(/([A-Za-z]+(?:['’-][A-Za-z]+)*)/)
    .map((token, index) => {
      const normalized = normalizeHighlightWord(token);
      const savedWord = /^[A-Za-z]/.test(token)
        ? highlightWordCandidates(normalized).find((word) =>
            studyWords.has(word)
          )
        : null;
      const saved = Boolean(savedWord);
      const highlightColor = saved
        ? normalizeHighlightColor(studyWords.get(savedWord))
        : null;
      return /^[A-Za-z]/.test(token) ? (
        <button
          className={`word-token ${
            saved ? `is-saved-word highlight--${highlightColor}` : ""
          }`}
          key={`${token}-${index}`}
          onClick={() => onWord(token)}
                  title={saved ? "Saved" : undefined}
        >
          {token}
        </button>
      ) : (
        <span key={`punct-${index}`}>{token}</span>
      );
    });
}

function normalizeHighlightWord(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/^[^a-z'-]+|[^a-z'-]+$/g, "");
}

function highlightWordCandidates(word) {
  const candidates = [word];
  if (word.endsWith("'s")) candidates.push(word.slice(0, -2));
  if (word.endsWith("ies")) candidates.push(`${word.slice(0, -3)}y`);
  if (word.endsWith("ing")) {
    candidates.push(word.slice(0, -3));
    candidates.push(`${word.slice(0, -3)}e`);
  }
  if (word.endsWith("ed")) {
    candidates.push(word.slice(0, -2));
    candidates.push(word.slice(0, -1));
  }
  if (word.endsWith("es")) candidates.push(word.slice(0, -2));
  if (word.endsWith("s")) candidates.push(word.slice(0, -1));
  return [...new Set(candidates.filter(Boolean))];
}

function WordDrawer({
  selected,
  locale,
  rate,
  onClose,
  onUpdate,
  onStudyChange,
  showNotice
}) {
  const [analyzing, setAnalyzing] = useState(false);
  const entry = selected.entry;
  const study = entry?.study;
  const [highlightColor, setHighlightColor] = useState(() =>
    normalizeHighlightColor(study?.highlightColor)
  );

  useEffect(() => {
    setHighlightColor(normalizeHighlightColor(study?.highlightColor));
  }, [entry?.headword, study?.highlightColor]);

  const pronounce = (targetLocale) => {
    try {
      speakText(entry?.headword || selected.word, {
        locale: targetLocale,
        rate: Math.max(0.75, rate)
      });
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  const analyze = async () => {
    setAnalyzing(true);
    try {
      const context = await api.analyzeContext({
        word: entry?.headword || selected.word,
        sentence: selected.sentence.english
      });
      onUpdate((current) => ({ ...current, context }));
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleStudy = async () => {
    const word = entry?.headword || selected.word;
    try {
      if (study) {
        await api.removeWord(word);
        onStudyChange(word, false);
        onUpdate((current) => ({
          ...current,
          entry: { ...current.entry, study: null }
        }));
        showNotice("Removed from vocabulary");
      } else {
        const saved = await api.saveWord(word, {
          state: "learning",
          sentenceId: selected.sentence.id,
          contextMeaning: selected.context?.contextMeaning || "",
          highlightColor
        });
        onStudyChange(saved.headword, true, saved.highlightColor);
        onUpdate((current) => ({
          ...current,
          entry: { ...current.entry, study: saved }
        }));
        showNotice("Saved to vocabulary");
      }
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  const changeHighlightColor = async (color) => {
    const previousColor = normalizeHighlightColor(study?.highlightColor);
    setHighlightColor(color);
    if (!study) return;
    const word = entry?.headword || selected.word;
    onStudyChange(word, true, color);
    try {
      const saved = await api.changeWordColor(word, color);
      onStudyChange(saved.headword, true, saved.highlightColor);
      onUpdate((current) => ({
        ...current,
        entry: { ...current.entry, study: saved }
      }));
      showNotice(`Color: ${HIGHLIGHT_COLORS.find((item) => item.id === color)?.label}`);
    } catch (error) {
      setHighlightColor(previousColor);
      onStudyChange(word, true, previousColor);
      showNotice(error.message, "error");
    }
  };

  return (
    <aside className="word-drawer">
      <button className="drawer-close icon-button" onClick={onClose}>
        <X size={18} />
      </button>
      {selected.loading ? (
        <div className="drawer-loading">
          <LoaderCircle size={22} className="spin" />
          <span>Loading</span>
        </div>
      ) : (
        <>
          <div className="word-heading">
            <div className="word-heading__main">
              <div className="word-heading__line">
                <h2>{entry?.headword || selected.word}</h2>
                {entry?.cet6 && <span className="cet-badge">CET-6</span>}
              </div>
              {entry?.phonetic && (
                <p className="phonetic">/ {entry.phonetic} /</p>
              )}
            </div>
          </div>

          <div className="pronunciation-row">
            <button onClick={() => pronounce("en-GB")}>
              <Volume2 size={16} />
              UK
            </button>
            <button onClick={() => pronounce("en-US")}>
              <Volume2 size={16} />
              US
            </button>
          </div>

          <div className="definition-block">
            <h3>Meanings</h3>
            {entry?.definitions?.length ? (
              <ol>
                {entry.definitions.map((definition) => (
                  <li key={definition}>{definition}</li>
                ))}
              </ol>
            ) : (
              <p className="muted">
                No definition.
              </p>
            )}
          </div>

          {selected.context ? (
            <div className="context-result">
              <h3>Context</h3>
              <strong>{selected.context.contextMeaning || "—"}</strong>
              {selected.context.partOfSpeech && (
                <p>{selected.context.partOfSpeech}</p>
              )}
              {selected.context.phrase && (
                <p>
                  <span>Phrase</span> {selected.context.phrase}
                </p>
              )}
              {selected.context.cet6Note && (
                <p className="cet-note">{selected.context.cet6Note}</p>
              )}
            </div>
          ) : null}

          <div className="word-drawer-actions">
            <HighlightColorPicker
              value={highlightColor}
              onChange={changeHighlightColor}
            />
            <div className="word-drawer-action-buttons">
              {!selected.context && (
                <button
                  className="context-button"
                  onClick={analyze}
                  disabled={analyzing}
                >
                  {analyzing ? (
                    <LoaderCircle size={15} className="spin" />
                  ) : (
                    <Sparkles size={15} />
                  )}
                  {analyzing ? "Analyzing" : "Context"}
                </button>
              )}
              <button
                className={`word-save-action ${
                  study ? "is-saved" : ""
                }`}
                onClick={toggleStudy}
              >
                {study ? <Check size={16} /> : <Bookmark size={16} />}
                {study ? "Saved" : "Save"}
              </button>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}

function HighlightColorPicker({ value, onChange }) {
  return (
    <div
      className="highlight-picker"
      role="group"
      aria-label="Highlight color"
    >
      <div className="highlight-picker__options">
        {HIGHLIGHT_COLORS.map((color) => {
          const selected = value === color.id;
          return (
            <button
              type="button"
              key={color.id}
              className={`highlight-swatch highlight--${color.id} ${
                selected ? "is-selected" : ""
              }`}
              onClick={() => onChange(color.id)}
              aria-label={color.label}
              aria-pressed={selected}
              title={color.label}
            >
              {selected && <Check size={13} strokeWidth={2.4} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
