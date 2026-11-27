import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock3,
  FileText,
  Search,
  X
} from "lucide-react";
import { Link } from "react-router-dom";
import { AppContext } from "../App";
import FolioFrame from "../components/FolioFrame";
import { api } from "../lib/api";

const LIBRARY_NOTE_KEY = "echofolio.library.note";

export default function HomePage() {
  const [passages, setPassages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [libraryNote, setLibraryNote] = useState(() => {
    try {
      return window.localStorage.getItem(LIBRARY_NOTE_KEY) || "";
    } catch {
      return "";
    }
  });
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const { status, showNotice } = useContext(AppContext);

  const load = async () => {
    setLoading(true);
    try {
      setPassages(await api.passages());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(LIBRARY_NOTE_KEY, libraryNote);
    } catch {
      // The note remains editable even if browser storage is unavailable.
    }
  }, [libraryNote]);

  useEffect(() => {
    if (!pendingDelete) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape" && !deleting) setPendingDelete(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [pendingDelete, deleting]);

  const remove = async (passage) => {
    if (!passage || deleting) return;
    setDeleting(true);
    try {
      await api.deletePassage(passage.id);
      setPassages((items) => items.filter((item) => item.id !== passage.id));
      setPendingDelete(null);
      showNotice("Material deleted");
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setDeleting(false);
    }
  };

  const visiblePassages = passages.filter((passage) =>
    passage.title.toLowerCase().includes(query.trim().toLowerCase())
  );
  const readyCount = passages.filter((passage) => passage.status === "ready").length;
  const reviewCount = passages.length - readyCount;

  return (
    <FolioFrame variant="library">
      <div className="home-page library-book-page page-enter">
        <aside className="library-index-page">
          <div className="library-title-block">
            <h1>Library</h1>
          </div>

          <div className="library-summary">
            <div className="library-summary-card library-summary-card--all">
              <span>All</span>
              <strong>{passages.length}</strong>
            </div>
            <div className="library-summary-card library-summary-card--ready">
              <span>Ready</span>
              <strong>{readyCount}</strong>
            </div>
            <div className="library-summary-card library-summary-card--review">
              <span>Review</span>
              <strong>{reviewCount}</strong>
            </div>
          </div>

          <div className="library-actions-card library-notepad">
            <span className="library-note-star" aria-hidden="true">
              ☆
            </span>
            <h2 className="library-notepad-title">Notes</h2>
            <textarea
              className="library-notepad-input"
              value={libraryNote}
              onChange={(event) => setLibraryNote(event.target.value)}
              placeholder={"Write a plan for today...\n\nor a line worth remembering."}
              aria-label="Library notes"
            />
          </div>

          {!status?.configured && (
            <p className="library-config-note">
              Add your API Key in <Link to="/settings">API Settings</Link>.
            </p>
          )}
        </aside>

        <section className="library-section">
          <div className="section-heading">
            <h2>Materials</h2>
            <span className="section-count">{visiblePassages.length}</span>
          </div>

          <label className="library-search">
            <Search size={17} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search materials"
            />
          </label>

          {loading ? (
            <LibrarySkeleton />
          ) : visiblePassages.length ? (
            <div className="passage-ledger">
              {visiblePassages.map((passage, index) => (
                <article className="ledger-row" key={passage.id}>
                  <span className="ledger-index">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="ledger-main">
                    <div className="ledger-title-line">
                      <div className="ledger-title">
                        <h3>{passage.title}</h3>
                        <StatusBadge status={passage.status} />
                      </div>
                      <div className="ledger-title-actions">
                        <Link
                          className="ledger-circle-action ledger-circle-action--open"
                          to={
                            passage.status === "ready"
                              ? `/passage/${passage.id}?resume=1`
                              : `/import?passage=${passage.id}`
                          }
                          aria-label={
                            passage.status === "ready"
                              ? `Open ${passage.title}`
                              : `Review ${passage.title}`
                          }
                        >
                          <span aria-hidden="true">→</span>
                        </Link>
                        <button
                          className="ledger-circle-action ledger-circle-action--delete"
                          onClick={() => setPendingDelete(passage)}
                          aria-label={`Delete ${passage.title}`}
                        >
                          <span aria-hidden="true">×</span>
                        </button>
                      </div>
                    </div>
                    <div className="ledger-meta">
                      <span>{formatDate(passage.lastStudiedAt || passage.updatedAt)}</span>
                      <span>{passage.wordCount} words</span>
                      <span>{passage.imageCount || "Demo"} pages</span>
                      {passage.status === "ready" &&
                        passage.progress?.bookmarkSentenceId && (
                          <Link
                            className="ledger-bookmark-link"
                            to={`/passage/${passage.id}?bookmark=1`}
                            aria-label={`Open bookmark in ${passage.title}`}
                            title="Bookmark"
                          >
                            <Bookmark size={14} fill="currentColor" />
                          </Link>
                        )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-library">
              <BookOpen size={32} />
              <h3>{query ? "No results" : "No materials"}</h3>
              <p>
                {query
                  ? "Try another title."
                  : "Import a photo to begin."}
              </p>
              {!query && (
                <Link className="text-link" to="/import">
                  Import <ArrowRight size={16} />
                </Link>
              )}
            </div>
          )}
        </section>
      </div>
      {pendingDelete &&
        createPortal(
          <div
            className="library-delete-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !deleting) {
                setPendingDelete(null);
              }
            }}
          >
            <section
              className="library-delete-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="library-delete-title"
            >
              <button
                type="button"
                className="library-delete-close"
                onClick={() => setPendingDelete(null)}
                disabled={deleting}
                aria-label="Close"
              >
                <X size={16} />
              </button>
              <h2 id="library-delete-title">Delete material?</h2>
              <p>{pendingDelete.title}</p>
              <div className="library-delete-actions">
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => setPendingDelete(null)}
                  disabled={deleting}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="button library-delete-confirm"
                  onClick={() => remove(pendingDelete)}
                  disabled={deleting}
                >
                  {deleting ? "Deleting…" : "Delete"}
                </button>
              </div>
            </section>
          </div>,
          document.body
        )}
    </FolioFrame>
  );
}

function ProofPaper() {
  return (
    <div className="proof-stage" aria-hidden="true">
      <div className="proof-paper proof-paper--back" />
      <div className="proof-paper">
        <div className="paper-header">
          <span>SECTION C</span>
          <span>LISTENING PASSAGE</span>
        </div>
        <div className="paper-rule" />
        <div className="paper-line paper-line--70" />
        <div className="paper-line paper-line--92" />
        <div className="paper-line paper-line--86" />
        <div className="paper-sentence">
          Urban gardens provide a surprising variety of plants,
          <span className="paper-word">essential</span> for pollinators.
        </div>
        <div className="paper-line paper-line--90" />
        <div className="paper-line paper-line--66" />
        <div className="proof-mark">Ignore notes</div>
        <div className="listening-ruler">
          <span />
          <div>
            <small>Playing</small>
            <strong>Sentence 04</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ status }) {
  const mapping = {
    ready: ["Ready", CheckCircle2],
    review: ["Review", FileText],
    processing: ["Processing", Clock3],
    failed: ["Retry", Clock3]
  };
  const [label, Icon] = mapping[status] || mapping.review;
  return (
    <span
      className={`status-badge status-badge--${status} ${
        status === "ready" ? "status-badge--icon-only" : ""
      }`}
      aria-label={label}
      title={label}
    >
      <Icon size={13} />
      {status === "ready" ? null : label}
    </span>
  );
}

function LibrarySkeleton() {
  return (
    <div className="passage-ledger" aria-label="Loading">
      {[0, 1, 2].map((item) => (
        <div className="ledger-row ledger-row--skeleton" key={item}>
          <span />
          <div />
          <span />
        </div>
      ))}
    </div>
  );
}

function formatDate(value) {
  if (!value) return "Not started";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}
