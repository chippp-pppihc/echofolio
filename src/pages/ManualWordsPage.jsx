import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpenText,
  Check,
  ChevronDown,
  Highlighter,
  LoaderCircle,
  PencilLine,
  Plus,
  Search,
  Trash2,
  Volume2,
  X
} from "lucide-react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { AppContext } from "../App";
import FolioFrame from "../components/FolioFrame";
import MeaningHighlighter from "../components/MeaningHighlighter";
import { api } from "../lib/api";
import {
  nextHighlightColor,
  normalizeHighlightColor
} from "../lib/highlightColors";
import { speakText } from "../lib/speech";
import { getWordMeaning, getWordPartOfSpeech } from "../lib/wordMeaning";

export default function ManualWordsPage() {
  const { showNotice } = useContext(AppContext);
  const [word, setWord] = useState("");
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");
  const [words, setWords] = useState([]);
  const [folders, setFolders] = useState([]);
  const [selectedFolderId, setSelectedFolderId] = useState("inbox");
  const [newFolderName, setNewFolderName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [renamingFolder, setRenamingFolder] = useState(null);
  const [renameName, setRenameName] = useState("");
  const [pendingFolderDelete, setPendingFolderDelete] = useState(null);
  const [folderActionBusy, setFolderActionBusy] = useState(false);
  const [meaningMarkerActive, setMeaningMarkerActive] = useState(false);

  const updateWordsAndCounts = (nextWords) => {
    setWords(nextWords);
    setFolders((items) =>
      items.map((folder) => ({
        ...folder,
        wordCount: nextWords.filter((item) => item.folder?.id === folder.id)
          .length
      }))
    );
  };

  const load = async () => {
    setLoading(true);
    try {
      const [nextWords, nextFolders] = await Promise.all([
        api.manualVocabulary(),
        api.manualVocabularyFolders()
      ]);
      setWords(nextWords);
      setFolders(nextFolders);
      if (
        nextFolders.length &&
        !nextFolders.some((folder) => folder.id === selectedFolderId)
      ) {
        setSelectedFolderId(nextFolders[0].id);
      }
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filteredWords = useMemo(() => {
    const value = query.trim().toLowerCase();
    const folderWords = words.filter(
      (item) => item.folder?.id === selectedFolderId
    );
    if (!value) return folderWords;
    return folderWords.filter(
      (item) =>
        item.headword.toLowerCase().includes(value) ||
        item.contextMeaning.toLowerCase().includes(value)
    );
  }, [query, words, selectedFolderId]);

  const createFolder = async (event) => {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name) {
      showNotice("Enter a folder name", "error");
      return;
    }
    try {
      const folder = await api.createManualVocabularyFolder(name);
      setFolders((items) => [...items, folder]);
      setSelectedFolderId(folder.id);
      setNewFolderName("");
      showNotice("Folder created");
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  const selectedFolder =
    folders.find((folder) => folder.id === selectedFolderId) || folders[0] || null;

  const beginRenameFolder = () => {
    if (!selectedFolder || selectedFolder.id === "inbox") return;
    setRenamingFolder(selectedFolder);
    setRenameName(selectedFolder.name);
  };

  const renameFolder = async (event) => {
    event.preventDefault();
    const name = renameName.trim();
    if (!renamingFolder || !name) {
      showNotice("Enter a folder name", "error");
      return;
    }
    setFolderActionBusy(true);
    try {
      const updated = await api.renameManualVocabularyFolder(
        renamingFolder.id,
        name
      );
      setFolders((items) =>
        items.map((folder) =>
          folder.id === updated.id ? updated : folder
        )
      );
      setWords((items) =>
        items.map((item) =>
          item.folder?.id === updated.id
            ? { ...item, folder: { ...item.folder, name: updated.name } }
            : item
        )
      );
      setRenamingFolder(null);
      setRenameName("");
      showNotice("Folder renamed");
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setFolderActionBusy(false);
    }
  };

  const deleteFolder = async () => {
    if (!pendingFolderDelete) return;
    setFolderActionBusy(true);
    try {
      const result = await api.deleteManualVocabularyFolder(
        pendingFolderDelete.id
      );
      setFolders((items) =>
        items.filter((folder) => folder.id !== pendingFolderDelete.id)
      );
      setWords((items) =>
        items.filter((item) => item.folder?.id !== pendingFolderDelete.id)
      );
      setSelectedFolderId("inbox");
      setPendingFolderDelete(null);
      showNotice(
        result.deletedWordCount === 1
          ? "Folder and 1 word deleted"
          : `Folder and ${result.deletedWordCount} words deleted`
      );
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setFolderActionBusy(false);
    }
  };

  const addWord = async (event) => {
    event.preventDefault();
    const headword = word.trim();
    if (!headword) {
      showNotice("Enter a word", "error");
      return;
    }
    setSaving(true);
    try {
      const saved = await api.saveManualWord(headword, {
        note: note.trim(),
        folderId: selectedFolderId
      });
      const nextWords = [
        saved,
        ...words.filter((item) => item.headword !== saved.headword)
      ];
      updateWordsAndCounts(nextWords);
      setWord("");
      setNote("");
      showNotice("Saved to My Words");
      try {
        speakText(saved.headword, {
          locale: "en-US",
          rate: 0.85,
          onError: () => showNotice("Word saved, but audio is unavailable", "error")
        });
      } catch {
        showNotice("Word saved, but audio is unavailable", "error");
      }
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const removeWord = async (headword) => {
    try {
      await api.removeManualWord(headword);
      updateWordsAndCounts(
        words.filter((item) => item.headword !== headword)
      );
      showNotice("Word removed");
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  const cycleWordColor = async (item) => {
    const previousColor = normalizeHighlightColor(item.highlightColor);
    const nextColor = nextHighlightColor(previousColor);
    setWords((items) =>
      items.map((wordItem) =>
        wordItem.headword === item.headword
          ? { ...wordItem, highlightColor: nextColor.id }
          : wordItem
      )
    );
    try {
      const updated = await api.changeManualWordColor(
        item.headword,
        nextColor.id
      );
      setWords((items) =>
        items.map((wordItem) =>
          wordItem.headword === item.headword ? updated : wordItem
        )
      );
      showNotice(`Color: ${nextColor.label}`);
    } catch (error) {
      setWords((items) =>
        items.map((wordItem) =>
          wordItem.headword === item.headword
            ? { ...wordItem, highlightColor: previousColor }
            : wordItem
        )
      );
      showNotice(error.message, "error");
    }
  };

  const saveMeaningHighlights = async (item, nextRanges) => {
    const previousRanges = item.meaningHighlights || [];
    const previousHighlighted = Boolean(item.meaningHighlighted);
    setWords((items) =>
      items.map((wordItem) =>
        wordItem.headword === item.headword
          ? {
              ...wordItem,
              meaningHighlighted: nextRanges.length > 0,
              meaningHighlights: nextRanges
            }
          : wordItem
      )
    );
    try {
      const updated = await api.changeManualWordMeaningHighlights(
        item.headword,
        nextRanges
      );
      setWords((items) =>
        items.map((wordItem) =>
          wordItem.headword === item.headword ? updated : wordItem
        )
      );
    } catch (error) {
      setWords((items) =>
        items.map((wordItem) =>
          wordItem.headword === item.headword
            ? {
                ...wordItem,
                meaningHighlighted: previousHighlighted,
                meaningHighlights: previousRanges
              }
            : wordItem
        )
      );
      showNotice(error.message, "error");
    }
  };

  const playWord = (headword) => {
    speakText(headword, {
      locale: "en-US",
      rate: 0.85,
      onError: () => showNotice("Audio unavailable", "error")
    });
  };

  return (
    <FolioFrame variant="manual-words">
      <div className="manual-words-page page-enter">
        <section className="manual-entry-page">
          <header className="manual-entry-heading">
            <h1>Add Words</h1>
          </header>

          <form className="manual-folder-create" onSubmit={createFolder}>
            <input
              value={newFolderName}
              onChange={(event) => setNewFolderName(event.target.value)}
              placeholder="New folder"
              maxLength="40"
            />
            <button type="submit" aria-label="Create folder">
              <Plus size={17} />
            </button>
          </form>

          <form className="manual-word-note" onSubmit={addWord}>
            <span className="manual-word-note__tape" aria-hidden="true" />
            <label>
              <span>Word</span>
              <input
                autoFocus
                value={word}
                onChange={(event) => setWord(event.target.value)}
                placeholder="e.g. encounter"
                autoComplete="off"
              />
            </label>
            <div className="manual-word-note__field">
              <span>Folder</span>
              <FolderSelect
                folders={folders}
                value={selectedFolderId}
                onChange={setSelectedFolderId}
                variant="note"
              />
            </div>
            <label>
              <span>Note</span>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Meaning or a memory cue (optional)"
                rows="4"
              />
            </label>
            <button
              className="manual-word-save"
              type="submit"
              disabled={saving}
              aria-label="Save word"
            >
              {saving ? (
                <LoaderCircle className="spin" size={19} />
              ) : (
                <Check size={20} />
              )}
            </button>
          </form>

        </section>

        <section className="manual-list-page">
          <header className="manual-list-heading">
            <div>
              <h2>My Words</h2>
            </div>
            <div className="manual-list-heading__tools">
              <button
                type="button"
                className={`manual-meaning-marker-toggle ${
                  meaningMarkerActive ? "is-active" : ""
                }`}
                onClick={() => setMeaningMarkerActive((active) => !active)}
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
                <Highlighter size={15} aria-hidden="true" />
              </button>
              <Link to="/vocabulary?view=manual" className="manual-open-library">
                Vocabulary <ArrowRight size={16} />
              </Link>
            </div>
          </header>

          <label className="search-box manual-word-search">
            <Search size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search My Words"
            />
          </label>

          <div
            className={`manual-folder-toolbar ${
              renamingFolder ? "is-renaming" : ""
            }`}
          >
            <button
              type="button"
              className="manual-folder-action manual-folder-action--edit"
              onClick={beginRenameFolder}
              disabled={
                !selectedFolder ||
                selectedFolder.id === "inbox" ||
                folderActionBusy ||
                Boolean(renamingFolder)
              }
              aria-label="Rename current folder"
              title={
                selectedFolder?.id === "inbox"
                  ? "Inbox cannot be renamed"
                  : "Rename folder"
              }
            >
              <PencilLine size={15} />
            </button>
            <button
              type="button"
              className="manual-folder-action manual-folder-action--delete"
              onClick={() => setPendingFolderDelete(selectedFolder)}
              disabled={
                !selectedFolder ||
                selectedFolder.id === "inbox" ||
                folderActionBusy ||
                Boolean(renamingFolder)
              }
              aria-label="Delete current folder"
              title={
                selectedFolder?.id === "inbox"
                  ? "Inbox cannot be deleted"
                  : "Delete folder"
              }
            >
              <Trash2 size={15} />
            </button>
            {renamingFolder ? (
              <form className="manual-folder-rename" onSubmit={renameFolder}>
                <input
                  autoFocus
                  value={renameName}
                  onChange={(event) => setRenameName(event.target.value)}
                  maxLength="40"
                  aria-label="Folder name"
                />
                <button
                  type="submit"
                  disabled={folderActionBusy}
                  aria-label="Save folder name"
                >
                  {folderActionBusy ? (
                    <LoaderCircle className="spin" size={14} />
                  ) : (
                    <Check size={15} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenamingFolder(null);
                    setRenameName("");
                  }}
                  disabled={folderActionBusy}
                  aria-label="Cancel rename"
                >
                  <X size={14} />
                </button>
              </form>
            ) : (
              <div className="manual-folder-picker">
                <FolderSelect
                  folders={folders}
                  value={selectedFolderId}
                  onChange={setSelectedFolderId}
                  showCount
                  ariaLabel="Choose My Words folder"
                />
              </div>
            )}
          </div>

          {loading ? (
            <div className="page-loading page-loading--inline">
              <LoaderCircle size={22} className="spin" />
              <span>Loading</span>
            </div>
          ) : filteredWords.length ? (
            <div className="manual-word-stack">
              {filteredWords.map((item, index) => (
                <article
                  className={`manual-word-slip highlight--${normalizeHighlightColor(
                    item.highlightColor
                  )}`}
                  key={item.headword}
                >
                  <button
                    type="button"
                    className="manual-word-slip__index"
                    onClick={() => cycleWordColor(item)}
                    aria-label={`Change ${item.headword} highlight color`}
                    title="Change color"
                  >
                    {String(index + 1).padStart(2, "0")}
                  </button>
                  <div className="manual-word-slip__copy">
                    <strong>{item.headword}</strong>
                    {item.dictionary?.phonetic && (
                      <small>/ {item.dictionary.phonetic} /</small>
                    )}
                    <p>
                      {getWordPartOfSpeech(item.dictionary) && (
                        <span className="vocabulary-part-of-speech">
                          {getWordPartOfSpeech(item.dictionary)}
                        </span>
                      )}
                      <MeaningHighlighter
                        text={getWordMeaning(item, "No note yet")}
                        ranges={item.meaningHighlights}
                        legacyHighlighted={item.meaningHighlighted}
                        active={meaningMarkerActive}
                        className="manual-meaning-mark"
                        onChange={(nextRanges) =>
                          saveMeaningHighlights(item, nextRanges)
                        }
                      />
                    </p>
                  </div>
                  <div className="manual-word-slip__actions">
                    <button
                      type="button"
                      onClick={() => playWord(item.headword)}
                      aria-label={`Play ${item.headword}`}
                    >
                      <Volume2 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeWord(item.headword)}
                      aria-label={`Delete ${item.headword}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="manual-words-empty">
              <BookOpenText size={28} />
              <p>{query ? "No matching words" : "Write your first word"}</p>
            </div>
          )}
        </section>
      </div>
      {pendingFolderDelete &&
        createPortal(
          <div
            className="manual-folder-delete-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (
                event.target === event.currentTarget &&
                !folderActionBusy
              ) {
                setPendingFolderDelete(null);
              }
            }}
          >
            <section
              className="manual-folder-delete-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="manual-folder-delete-title"
            >
              <button
                type="button"
                className="manual-folder-delete-close"
                onClick={() => setPendingFolderDelete(null)}
                disabled={folderActionBusy}
                aria-label="Close"
              >
                <X size={16} />
              </button>
              <h2 id="manual-folder-delete-title">Delete folder?</h2>
              <p>{pendingFolderDelete.name}</p>
              <span>
                {pendingFolderDelete.wordCount === 1
                  ? "1 word will be permanently deleted."
                  : `${pendingFolderDelete.wordCount} words will be permanently deleted.`}
              </span>
              <div className="manual-folder-delete-actions">
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => setPendingFolderDelete(null)}
                  disabled={folderActionBusy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="button manual-folder-delete-confirm"
                  onClick={deleteFolder}
                  disabled={folderActionBusy}
                >
                  {folderActionBusy ? "Deleting…" : "Delete"}
                </button>
              </div>
            </section>
          </div>,
          document.body
        )}
    </FolioFrame>
  );
}

function FolderSelect({
  folders,
  value,
  onChange,
  showCount = false,
  variant = "picker",
  ariaLabel = "Choose folder"
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const selected =
    folders.find((folder) => folder.id === value) || folders[0] || null;

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const closeWithEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeWithEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeWithEscape);
    };
  }, [open]);

  return (
    <div
      className={`paper-select paper-select--${variant} ${
        open ? "is-open" : ""
      }`}
      ref={rootRef}
    >
      <button
        type="button"
        className="paper-select__trigger"
        onClick={() => setOpen((current) => !current)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span>{selected?.name || "Choose folder"}</span>
        {showCount && selected && (
          <small>{selected.wordCount}</small>
        )}
        <ChevronDown size={14} aria-hidden="true" />
      </button>

      {open && (
        <div className="paper-select__menu" role="listbox">
          {folders.map((folder) => {
            const active = folder.id === value;
            return (
              <button
                type="button"
                className={active ? "is-selected" : ""}
                key={folder.id}
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(folder.id);
                  setOpen(false);
                }}
              >
                <span>{folder.name}</span>
                {showCount && <small>{folder.wordCount}</small>}
                {active && <Check size={13} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
