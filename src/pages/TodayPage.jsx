import { useContext, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bookmark,
  BookOpenText,
  FilePlus2,
  FolderOpen,
  Highlighter,
  MoreHorizontal,
  NotebookPen,
  Play,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AppContext } from "../App";
import { api } from "../lib/api";

export default function TodayPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [passages, setPassages] = useState([]);
  const [currentStudy, setCurrentStudy] = useState(null);
  const [words, setWords] = useState([]);
  const [manualWords, setManualWords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [openingFromCover, setOpeningFromCover] = useState(
    () => Boolean(location.state?.fromLanding)
  );
  const { showNotice } = useContext(AppContext);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.passages(),
      api.currentStudy(),
      api.vocabulary(),
      api.manualVocabulary()
    ])
      .then(([nextPassages, nextCurrent, nextWords, nextManualWords]) => {
        if (!active) return;
        const currentSummary = nextPassages.find(
          (passage) => passage.id === nextCurrent?.id
        );
        setPassages(nextPassages);
        setCurrentStudy(
          nextCurrent?.status === "ready"
            ? {
                ...(currentSummary || {}),
                ...nextCurrent,
                wordCount:
                  currentSummary?.wordCount ?? nextCurrent.wordCount ?? 0
              }
            : null
        );
        setWords(nextWords);
        setManualWords(nextManualWords);
      })
      .catch((error) => {
        if (active) showNotice(error.message, "error");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!openingFromCover) return undefined;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const timer = window.setTimeout(
      () => {
        setOpeningFromCover(false);
        navigate("/today", { replace: true, state: null });
      },
      reducedMotion ? 180 : 1120
    );
    return () => window.clearTimeout(timer);
  }, [openingFromCover]);

  const recentPassages = useMemo(() => passages.slice(0, 3), [passages]);
  const bookmarks = useMemo(
    () =>
      passages
        .filter((passage) => passage.progress?.bookmarkSentenceId)
        .slice(0, 3),
    [passages]
  );
  const learningWords = words.filter((word) => word.state !== "mastered").length;
  const masteredWords = words.length - learningWords;
  const learningManualWords = manualWords.filter(
    (word) => word.state !== "mastered"
  ).length;
  const masteredManualWords = manualWords.length - learningManualWords;
  const currentProgress = getPassageProgress(currentStudy);

  return (
    <div
      className={`today-page ${openingFromCover ? "is-opening-from-cover" : ""}`}
    >
      {openingFromCover && <CoverOpeningTransition />}

      <section className="today-folio" aria-labelledby="today-heading">
        <div className="today-folio__rings" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6].map((ring) => (
            <span key={ring} />
          ))}
        </div>

        <article className="today-sheet today-sheet--left">
          <header className="today-heading">
            <div>
              <p>{formatToday()}</p>
              <h1 id="today-heading">Today</h1>
            </div>
          </header>

          <div className="today-paper-label today-paper-label--butter">
            <Bookmark size={17} />
            <span>Continue learning</span>
          </div>

          {currentStudy ? (
            <section className="continue-card">
              <div className="continue-card__head">
                <span className="continue-card__index">01</span>
                <div>
                  <h2>{currentStudy.title}</h2>
                  <p>
                    CET-6 · {currentStudy.wordCount || 0} words ·{" "}
                    {currentStudy.sourceType === "dialogue"
                      ? "Conversation"
                      : "Listening passage"}
                  </p>
                </div>
                <strong>{currentProgress}%</strong>
              </div>
              <div
                className="continue-progress"
                style={{ "--today-progress": `${currentProgress}%` }}
              >
                <span />
                <i />
              </div>
              <div className="continue-card__position">
                <span>Last position</span>
                <strong>
                  {currentStudy.progress?.lastSentenceId
                    ? `${currentProgress}% complete`
                    : "Ready to begin"}
                </strong>
              </div>
              <div className="continue-card__actions">
                <Link
                  className="button button--primary"
                  to={`/passage/${currentStudy.id}?resume=1`}
                >
                  <Play size={16} fill="currentColor" />
                  Resume
                </Link>
                <Link
                  className="button button--secondary button--icon-only"
                  to={`/passage/${currentStudy.id}`}
                  aria-label="Open material"
                >
                  <MoreHorizontal size={18} />
                </Link>
              </div>
            </section>
          ) : (
            <section className="continue-card continue-card--empty">
              <h2>No current study</h2>
              <Link className="button button--primary" to="/import">
                <FilePlus2 size={17} />
                Import material
              </Link>
            </section>
          )}

          <div className="today-paper-label today-paper-label--lavender">
            <Bookmark size={16} />
            <span>Recent bookmarks</span>
            <Link to="/library">View all</Link>
          </div>

          <div className="bookmark-paper">
            {bookmarks.length ? (
              bookmarks.map((passage, index) => (
                <Link
                  key={passage.id}
                  to={`/passage/${passage.id}?bookmark=1`}
                  className="bookmark-row"
                >
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <strong>{passage.title}</strong>
                  <Bookmark size={15} fill="currentColor" />
                </Link>
              ))
            ) : (
              <div className="bookmark-row bookmark-row--empty">
                <span>—</span>
                <strong>No bookmarks</strong>
              </div>
            )}
          </div>
        </article>

        <article className="today-sheet today-sheet--right">
          <div className="today-paper-label today-paper-label--blush today-materials-label">
            <BookOpenText size={18} />
            <span>Recent files</span>
          </div>

          <div className="today-materials">
            {loading ? (
              <TodayRowsSkeleton />
            ) : recentPassages.length ? (
              recentPassages.map((passage, index) => (
                <Link
                  key={passage.id}
                  className={`today-material today-material--${index + 1}`}
                  to={
                    passage.status === "ready"
                      ? `/passage/${passage.id}?resume=1`
                      : `/import?passage=${passage.id}`
                  }
                >
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <div>
                    <strong>{passage.title}</strong>
                    <small>
                      CET-6 · {passage.wordCount || 0} words ·{" "}
                      {formatMaterialDate(passage.updatedAt)}
                    </small>
                  </div>
                  <i
                    className={`today-material__action ${
                      passage.status !== "ready" ? "needs-review" : ""
                    }`}
                  >
                    {passage.status === "ready" ? (
                      <Play size={16} fill="currentColor" />
                    ) : (
                      <ArrowRight size={16} />
                    )}
                  </i>
                </Link>
              ))
            ) : (
              <div className="today-materials-empty">
                <p>No materials</p>
                <Link className="text-link" to="/import">
                  Import a passage <ArrowRight size={15} />
                </Link>
              </div>
            )}
          </div>

          <div className="today-paper-label today-paper-label--butter today-words-label">
            <Highlighter size={17} />
            <span>Words</span>
            <Link to="/vocabulary">Review all</Link>
          </div>

          <div className="today-word-stats">
            <div>
              <strong>{learningWords}</strong>
              <span>Learning</span>
            </div>
            <div>
              <strong>{masteredWords}</strong>
              <span>Mastered</span>
            </div>
            <div>
              <strong>{words.length}</strong>
              <span>Saved total</span>
            </div>
          </div>

          <div className="today-my-words-label">
            <NotebookPen size={14} aria-hidden="true" />
            <span>My Words</span>
            <Link to="/vocabulary?view=manual">Review</Link>
          </div>

          <div className="today-word-stats today-word-stats--manual">
            <div>
              <strong>{learningManualWords}</strong>
              <span>Learning</span>
            </div>
            <div>
              <strong>{masteredManualWords}</strong>
              <span>Mastered</span>
            </div>
            <div>
              <strong>{manualWords.length}</strong>
              <span>Saved total</span>
            </div>
          </div>

          <div className="today-pocket">
            <Link to="/library">
              <FolderOpen size={27} />
              <span>Library</span>
            </Link>
            <Link to="/import">
              <FilePlus2 size={27} />
              <span>Import</span>
            </Link>
            <Link to="/vocabulary">
              <BookOpenText size={27} />
              <span>Vocabulary</span>
            </Link>
          </div>
        </article>
      </section>
    </div>
  );
}

function CoverOpeningTransition() {
  return (
    <div className="cover-transition" aria-hidden="true">
      <div className="cover-transition__book">
        <div className="cover-transition__underlay" />
        <div className="cover-transition__cover">
          <span />
          <strong>EchoFolio</strong>
        </div>
      </div>
    </div>
  );
}

function TodayRowsSkeleton() {
  return (
    <>
      {[0, 1, 2].map((item) => (
        <div className="today-material today-material--skeleton" key={item}>
          <span />
          <div />
          <i />
        </div>
      ))}
    </>
  );
}

function getPassageProgress(passage) {
  if (!passage?.segments?.length || !passage.progress?.lastSentenceId) return 0;
  const sentences = passage.segments.flatMap((segment) => segment.sentences || []);
  const currentIndex = sentences.findIndex(
    (sentence) => sentence.id === passage.progress.lastSentenceId
  );
  if (currentIndex < 0 || !sentences.length) return 0;
  return Math.max(1, Math.round(((currentIndex + 1) / sentences.length) * 100));
}

function formatToday() {
  return new Intl.DateTimeFormat("en", {
    weekday: "long",
    month: "long",
    day: "numeric"
  }).format(new Date());
}

function formatMaterialDate(value) {
  if (!value) return "Not started";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric"
  }).format(new Date(value));
}
