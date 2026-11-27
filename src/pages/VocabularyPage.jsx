import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import {
  ArrowRight,
  BookOpenText,
  Check,
  Eye,
  EyeOff,
  Highlighter,
  LoaderCircle,
  Search,
  Trash2,
  Volume2,
  Plus
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { AppContext } from "../App";
import FolioFrame from "../components/FolioFrame";
import MeaningHighlighter from "../components/MeaningHighlighter";
import { api } from "../lib/api";
import {
  HIGHLIGHT_COLORS,
  nextHighlightColor,
  normalizeHighlightColor
} from "../lib/highlightColors";
import { speakText } from "../lib/speech";
import { getWordMeaning, getWordPartOfSpeech } from "../lib/wordMeaning";

const vocabularyViewKey = "tingye:vocabulary-view";

function buildColorSnapshot(group, colorFilter) {
  if (!group || colorFilter === "all") return null;
  return {
    filter: colorFilter,
    groupKey: group.passageId || "__unfiled",
    headwords: new Set(
      group.words
        .filter(
          (word) =>
            normalizeHighlightColor(word.highlightColor) === colorFilter
        )
        .map((word) => word.headword)
    )
  };
}

export default function VocabularyPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const collection =
    searchParams.get("view") === "manual" ? "manual" : "reading";
  const savedView = useRef(null);
  if (!savedView.current) savedView.current = readVocabularyView();

  const folderListRef = useRef(null);
  const wordListRef = useRef(null);
  const restoredScroll = useRef(false);
  const [words, setWords] = useState([]);
  const [manualFolders, setManualFolders] = useState([]);
  const [newFolderName, setNewFolderName] = useState("");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState(savedView.current.query);
  const [state, setState] = useState(savedView.current.state);
  const [selectedGroup, setSelectedGroup] = useState(
    savedView.current.selectedGroup
  );
  const [colorFilter, setColorFilter] = useState(
    savedView.current.colorFilter
  );
  const [colorSnapshot, setColorSnapshot] = useState(null);
  const [meaningsHidden, setMeaningsHidden] = useState(false);
  const [meaningMarkerActive, setMeaningMarkerActive] = useState(false);
  const [revealedMeanings, setRevealedMeanings] = useState(() => new Set());
  const {
    showNotice,
    rememberVocabularyDelete,
    vocabularyRevision
  } = useContext(AppContext);

  const load = async () => {
    setLoading(true);
    try {
      const params = {
        ...(query ? { q: query } : {}),
        ...(state ? { state } : {})
      };
      if (collection === "manual") {
        const [nextWords, nextFolders] = await Promise.all([
          api.manualVocabulary(params),
          api.manualVocabularyFolders()
        ]);
        setWords(nextWords);
        setManualFolders(nextFolders);
      } else {
        setWords(await api.vocabulary(params));
      }
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(load, 180);
    return () => window.clearTimeout(timer);
  }, [query, state, vocabularyRevision, collection]);

  const groups = useMemo(() => {
    if (collection === "manual") {
      return manualFolders.map((folder) => ({
        passageId: folder.id,
        title: folder.name,
        words: words.filter((word) => word.folder?.id === folder.id)
      }));
    }
    const grouped = new Map();
    for (const word of words) {
      const key = word.source?.passageId || "__unfiled";
      if (!grouped.has(key)) {
        grouped.set(key, {
          passageId: word.source?.passageId || null,
          title: word.source?.passageTitle || "Unfiled",
          words: []
        });
      }
      grouped.get(key).words.push(word);
    }
    return [...grouped.values()];
  }, [words, collection, manualFolders]);

  useEffect(() => {
    restoredScroll.current = false;
    setSelectedGroup(
      collection === "manual" ? manualFolders[0]?.id || "inbox" : null
    );
  }, [collection]);

  const createManualFolder = async (event) => {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name) {
      showNotice("Enter a folder name", "error");
      return;
    }
    try {
      const folder = await api.createManualVocabularyFolder(name);
      setManualFolders((items) => [...items, folder]);
      setSelectedGroup(folder.id);
      setNewFolderName("");
      showNotice("Folder created");
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  useEffect(() => {
    if (!groups.length) {
      setSelectedGroup(null);
      return;
    }
    if (
      !selectedGroup ||
      !groups.some(
        (group) => (group.passageId || "__unfiled") === selectedGroup
      )
    ) {
      setSelectedGroup(groups[0].passageId || "__unfiled");
    }
  }, [groups, selectedGroup]);

  useEffect(() => {
    const current = readVocabularyView();
    writeVocabularyView({
      query,
      state,
      selectedGroup,
      colorFilter,
      folderScrollTop: current.folderScrollTop,
      wordScrollTop: current.wordScrollTop
    });
  }, [query, state, selectedGroup, colorFilter]);

  useLayoutEffect(() => {
    if (loading || restoredScroll.current || !groups.length) return;
    restoredScroll.current = true;
    window.requestAnimationFrame(() => {
      if (folderListRef.current) {
        folderListRef.current.scrollTop = Number(
          savedView.current.folderScrollTop || 0
        );
      }
      if (wordListRef.current) {
        wordListRef.current.scrollTop = Number(
          savedView.current.wordScrollTop || 0
        );
      }
    });
  }, [loading, groups]);

  const rememberInnerScroll = () => {
    const current = readVocabularyView();
    writeVocabularyView({
      ...current,
      folderScrollTop: folderListRef.current?.scrollTop || 0,
      wordScrollTop: wordListRef.current?.scrollTop || 0
    });
  };

  const selectGroup = (key) => {
    setSelectedGroup(key);
    if (wordListRef.current) wordListRef.current.scrollTop = 0;
    const current = readVocabularyView();
    writeVocabularyView({ ...current, selectedGroup: key, wordScrollTop: 0 });
  };

  const setWordState = async (word, nextState) => {
    try {
      const updated =
        collection === "manual"
          ? await api.saveManualWord(word.headword, {
              state: nextState
            })
          : await api.saveWord(word.headword, {
              state: nextState,
              contextMeaning: word.contextMeaning,
              sentenceId: null
            });
      setWords((items) =>
        items.map((item) =>
          item.headword === word.headword ? updated : item
        )
      );
      showNotice(
        nextState === "mastered"
          ? "Marked as learned"
          : "Moved to learning"
      );
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  const remove = async (word) => {
    try {
      const removed =
        collection === "manual"
          ? await api.removeManualWord(word.headword)
          : await api.removeWord(word.headword);
      setWords((items) =>
        items.filter((item) => item.headword !== word.headword)
      );
      if (collection === "manual") {
        showNotice("Word removed");
      } else {
        rememberVocabularyDelete(removed || word);
      }
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  const cycleWordColor = async (word) => {
    const previousColor = normalizeHighlightColor(word.highlightColor);
    const nextColor = nextHighlightColor(previousColor);
    setWords((items) =>
      items.map((item) =>
        item.headword === word.headword
          ? { ...item, highlightColor: nextColor.id }
          : item
      )
    );
    try {
      const updated =
        collection === "manual"
          ? await api.changeManualWordColor(word.headword, nextColor.id)
          : await api.changeWordColor(word.headword, nextColor.id);
      setWords((items) =>
        items.map((item) =>
          item.headword === word.headword ? updated : item
        )
      );
      showNotice(`Color: ${nextColor.label}`);
    } catch (error) {
      setWords((items) =>
        items.map((item) =>
          item.headword === word.headword
            ? { ...item, highlightColor: previousColor }
            : item
        )
      );
      showNotice(error.message, "error");
    }
  };

  const playWord = (word) => {
    try {
      speakText(word, {
        locale: "en-US",
        rate: 0.85,
        onError: () => showNotice("Audio unavailable", "error")
      });
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  const toggleAllMeanings = () => {
    setMeaningsHidden((hidden) => !hidden);
    setRevealedMeanings(new Set());
  };

  const toggleMeaningMarker = () => {
    setMeaningMarkerActive((active) => !active);
  };

  const saveMeaningHighlights = async (word, nextRanges) => {
    const previousRanges = word.meaningHighlights || [];
    const previousHighlighted = Boolean(word.meaningHighlighted);
    setWords((items) =>
      items.map((item) =>
        item.headword === word.headword
          ? {
              ...item,
              meaningHighlighted: nextRanges.length > 0,
              meaningHighlights: nextRanges
            }
          : item
      )
    );
    try {
      const updated =
        collection === "manual"
          ? await api.changeManualWordMeaningHighlights(
              word.headword,
              nextRanges
            )
          : await api.changeWordMeaningHighlights(word.headword, nextRanges);
      setWords((items) =>
        items.map((item) =>
          item.headword === word.headword ? updated : item
        )
      );
    } catch (error) {
      setWords((items) =>
        items.map((item) =>
          item.headword === word.headword
            ? {
                ...item,
                meaningHighlighted: previousHighlighted,
                meaningHighlights: previousRanges
              }
            : item
        )
      );
      showNotice(error.message, "error");
    }
  };

  const revealMeaning = (headword) => {
    setRevealedMeanings((current) => {
      const next = new Set(current);
      next.add(headword);
      return next;
    });
  };

  const activeGroup =
    groups.find(
      (group) => (group.passageId || "__unfiled") === selectedGroup
    ) || groups[0];
  const activeGroupKey = activeGroup?.passageId || "__unfiled";
  const snapshotApplies =
    colorSnapshot?.filter === colorFilter &&
    colorSnapshot?.groupKey === activeGroupKey;

  useEffect(() => {
    if (loading) return;
    setColorSnapshot(buildColorSnapshot(activeGroup, colorFilter));
  }, [loading, selectedGroup, collection, colorFilter]);

  const visibleWords = activeGroup
    ? activeGroup.words.filter(
        (word) =>
          colorFilter === "all" ||
          (snapshotApplies
            ? colorSnapshot.headwords.has(word.headword)
            : normalizeHighlightColor(word.highlightColor) === colorFilter)
      )
    : [];

  const selectColorFilter = (value) => {
    setColorSnapshot(buildColorSnapshot(activeGroup, value));
    setColorFilter(value);
    setRevealedMeanings(new Set());
    if (wordListRef.current) wordListRef.current.scrollTop = 0;
  };

  return (
    <FolioFrame variant="vocabulary">
      <div className="vocabulary-page vocabulary-book-layout page-enter">
        <aside className="vocabulary-folder-page">
          <div className="vocabulary-page-title">
            <h1>Vocabulary</h1>
            <div
              className="vocabulary-source-switch"
              aria-label="Vocabulary collection"
            >
              <button
                type="button"
                className={collection === "reading" ? "is-active" : ""}
                onClick={() => setSearchParams({})}
              >
                From Text
              </button>
              <button
                type="button"
                className={collection === "manual" ? "is-active" : ""}
                onClick={() => setSearchParams({ view: "manual" })}
              >
                My Words
              </button>
            </div>
          </div>

          <div className="vocabulary-left-tools">
            <label className="search-box vocabulary-search">
              <Search size={17} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search words"
              />
            </label>
            <span
              className="vocabulary-total"
              aria-label={`${words.length} words`}
            >
              <strong>{words.length}</strong>
              <small>words</small>
            </span>
          </div>

          <div className="filter-tabs vocabulary-filter-tabs">
            {[
              ["", "All"],
              ["learning", "Learning"],
              ["mastered", "Learned"]
            ].map(([value, label]) => (
              <button
                key={value}
                className={state === value ? "is-active" : ""}
                onClick={() => setState(value)}
              >
                {label}
              </button>
            ))}
          </div>

          {collection === "manual" && (
            <form
              className="vocabulary-folder-create"
              onSubmit={createManualFolder}
            >
              <input
                value={newFolderName}
                onChange={(event) => setNewFolderName(event.target.value)}
                placeholder="New folder"
                maxLength="40"
              />
              <button type="submit" aria-label="Create folder">
                <Plus size={15} />
              </button>
            </form>
          )}

          {loading ? (
            <div className="page-loading page-loading--inline">
              <LoaderCircle size={22} className="spin" />
              <span>Loading</span>
            </div>
          ) : groups.length ? (
            <nav
              className="vocabulary-folder-list"
              ref={folderListRef}
              onScroll={rememberInnerScroll}
              aria-label={
                collection === "manual" ? "Manual vocabulary" : "Vocabulary folders"
              }
            >
              {groups.map((group, groupIndex) => {
                const groupKey = group.passageId || "__unfiled";
                const active = groupKey === selectedGroup;
                return (
                  <button
                    type="button"
                    className={`vocabulary-folder ${
                      active ? "is-active" : ""
                    }`}
                    key={groupKey}
                    onClick={() => selectGroup(groupKey)}
                    aria-pressed={active}
                    >
                      <span className="vocabulary-folder__index">
                        {String(groupIndex + 1).padStart(2, "0")}
                      </span>
                      <span className="vocabulary-folder__copy">
                        <strong title={group.title}>{group.title}</strong>
                      </span>
                      <span className="vocabulary-folder__count">
                        {group.words.length}
                      </span>
                  </button>
                );
              })}
            </nav>
          ) : (
            <div className="vocabulary-folder-empty">
              <BookOpenText size={28} />
              <span>
                {query || state
                  ? "No results"
                  : collection === "manual"
                    ? "No manual words"
                    : "No saved words"}
              </span>
            </div>
          )}
        </aside>

        <section className="vocabulary-words-page">
          {activeGroup ? (
            <div className="vocabulary-words-sheet">
              <header className="vocabulary-words-heading">
                <h2 title={activeGroup.title}>{activeGroup.title}</h2>
                <div
                  className="vocabulary-color-filter"
                  aria-label="Filter words by color"
                >
                  <button
                    type="button"
                    className={`vocabulary-color-filter__swatch vocabulary-color-filter__swatch--all ${
                      colorFilter === "all" ? "is-active" : ""
                    }`}
                    onClick={() => selectColorFilter("all")}
                    aria-label="Show all colors"
                    aria-pressed={colorFilter === "all"}
                    title="All colors"
                  >
                    {colorFilter === "all" && <Check size={12} />}
                  </button>
                  {HIGHLIGHT_COLORS.map((color) => (
                    <button
                      type="button"
                      className={`vocabulary-color-filter__swatch highlight--${color.id} ${
                        colorFilter === color.id ? "is-active" : ""
                      }`}
                      key={color.id}
                      onClick={() => selectColorFilter(color.id)}
                      aria-label={`Show ${color.label.toLowerCase()} words`}
                      aria-pressed={colorFilter === color.id}
                      title={color.label}
                    >
                      {colorFilter === color.id && <Check size={12} />}
                    </button>
                  ))}
                </div>
                <div className="vocabulary-words-heading__tools">
                  <button
                    type="button"
                    className={`vocabulary-meaning-toggle vocabulary-meaning-marker-toggle ${
                      meaningMarkerActive ? "is-active" : ""
                    }`}
                    onClick={toggleMeaningMarker}
                    aria-pressed={meaningMarkerActive}
                    aria-label={
                      meaningMarkerActive
                        ? "Stop marking meanings"
                        : "Mark Chinese meanings"
                    }
                    title={
                      meaningMarkerActive
                        ? "Stop marking meanings"
                        : "Mark Chinese meanings"
                    }
                  >
                    <Highlighter size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`vocabulary-meaning-toggle ${
                      meaningsHidden ? "is-hidden" : ""
                    }`}
                    onClick={toggleAllMeanings}
                    aria-pressed={meaningsHidden}
                    aria-label={
                      meaningsHidden ? "Show all meanings" : "Hide meanings"
                    }
                    title={
                      meaningsHidden ? "Show all meanings" : "Hide meanings"
                    }
                  >
                    {meaningsHidden ? (
                      <EyeOff size={14} aria-hidden="true" />
                    ) : (
                      <Eye size={14} aria-hidden="true" />
                    )}
                  </button>
                  <span className="vocabulary-word-count">
                    {visibleWords.length}
                  </span>
                </div>
              </header>

              <div
                className="vocabulary-list"
                ref={wordListRef}
                onScroll={rememberInnerScroll}
              >
                {visibleWords.length ? visibleWords.map((word, index) => {
                  const meaning = getWordMeaning(word);
                  const meaningIsHidden =
                    meaningsHidden && !revealedMeanings.has(word.headword);
                  return (
                    <article
                      className={`vocabulary-row highlight--${normalizeHighlightColor(
                        word.highlightColor
                      )}`}
                      key={word.headword}
                    >
                    <button
                      type="button"
                      className="vocabulary-index vocabulary-index--highlight"
                      onClick={() => cycleWordColor(word)}
                      aria-label={`Change ${word.headword} highlight color`}
                      title="Change color"
                    >
                      {String(index + 1).padStart(2, "0")}
                    </button>

                    <div
                      className={`vocabulary-word ${
                        word.headword.length >= 13 ? "is-long-word" : ""
                      } ${
                        word.headword.length >= 20 ? "is-very-long-word" : ""
                      }`}
                    >
                      <div>
                        <h2>{word.headword}</h2>
                        <button
                          type="button"
                          className="word-audio"
                          onClick={() => playWord(word.headword)}
                          aria-label={`Play ${word.headword}`}
                          title={`Play ${word.headword}`}
                        >
                          <Volume2 size={15} />
                        </button>
                      </div>
                      {word.dictionary?.phonetic && (
                        <div className="vocabulary-word-meta">
                          <span className="vocabulary-phonetic">
                            / {word.dictionary.phonetic} /
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="vocabulary-meaning">
                      <strong className="vocabulary-definition">
                        <span
                          className={`vocabulary-definition__meaning ${
                            meaningIsHidden ? "is-covered" : ""
                          }`}
                        >
                          <span className="vocabulary-definition__text">
                            {getWordPartOfSpeech(word.dictionary) && (
                              <span className="vocabulary-part-of-speech">
                                {getWordPartOfSpeech(word.dictionary)}
                              </span>
                            )}
                            <MeaningHighlighter
                              text={meaning}
                              ranges={word.meaningHighlights}
                              legacyHighlighted={word.meaningHighlighted}
                              active={meaningMarkerActive}
                              className="vocabulary-meaning-mark"
                              onChange={(nextRanges) =>
                                saveMeaningHighlights(word, nextRanges)
                              }
                            />
                          </span>
                          {meaningIsHidden && (
                          <button
                            type="button"
                            className="vocabulary-meaning-cover"
                            onClick={() => revealMeaning(word.headword)}
                            aria-label={`Show meaning for ${word.headword}`}
                            title="Show meaning"
                          />
                          )}
                        </span>
                      </strong>
                      <div className="vocabulary-status">
                        {word.dictionary?.cet6 && (
                          <span className="cet-badge">CET-6</span>
                        )}
                        <div className="vocabulary-row-actions">
                          <button
                            className={`master-button master-button--icon ${
                              word.state === "mastered" ? "is-mastered" : ""
                            }`}
                            onClick={() =>
                              setWordState(
                                word,
                                word.state === "mastered"
                                  ? "learning"
                                  : "mastered"
                              )
                            }
                            aria-label={
                              word.state === "mastered"
                                ? `Move ${word.headword} to learning`
                                : `Mark ${word.headword} learned`
                            }
                            title={
                              word.state === "mastered"
                                ? "Move to learning"
                                : "Mark learned"
                            }
                          >
                            <Check size={16} />
                          </button>
                          <button
                            className="icon-button icon-button--danger"
                            onClick={() => remove(word)}
                            aria-label={`Delete ${word.headword}`}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    </div>
                    </article>
                  );
                }) : (
                  <div className="vocabulary-color-empty">
                    No words in this color
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="vocabulary-right-empty">
              <BookOpenText size={30} />
              <Link
                to={collection === "manual" ? "/add-words" : "/library"}
                className="text-link"
              >
                {collection === "manual" ? "Add Words" : "Library"}{" "}
                <ArrowRight size={16} />
              </Link>
            </div>
          )}
        </section>
      </div>
    </FolioFrame>
  );
}

function readVocabularyView() {
  if (typeof window === "undefined") {
    return {
      query: "",
      state: "",
      selectedGroup: null,
      colorFilter: "all",
      folderScrollTop: 0,
      wordScrollTop: 0
    };
  }
  try {
    const stored = JSON.parse(
      window.sessionStorage.getItem(vocabularyViewKey) || "{}"
    );
    return {
      query: typeof stored.query === "string" ? stored.query : "",
      state: ["", "learning", "mastered"].includes(stored.state)
        ? stored.state
        : "",
      selectedGroup:
        typeof stored.selectedGroup === "string"
          ? stored.selectedGroup
          : Array.isArray(stored.expandedGroups)
            ? stored.expandedGroups[0] || null
            : null,
      colorFilter:
        stored.colorFilter === "all" ||
        HIGHLIGHT_COLORS.some((color) => color.id === stored.colorFilter)
          ? stored.colorFilter
          : "all",
      folderScrollTop: Number(stored.folderScrollTop || 0),
      wordScrollTop: Number(stored.wordScrollTop || 0)
    };
  } catch {
    return {
      query: "",
      state: "",
      selectedGroup: null,
      colorFilter: "all",
      folderScrollTop: 0,
      wordScrollTop: 0
    };
  }
}

function writeVocabularyView(view) {
  try {
    window.sessionStorage.setItem(vocabularyViewKey, JSON.stringify(view));
  } catch {
    // The page remains usable when session storage is unavailable.
  }
}
