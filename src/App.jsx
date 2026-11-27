import { createContext, useEffect, useRef, useState } from "react";
import {
  BookMarked,
  BookOpenText,
  CalendarDays,
  FolderOpen,
  PencilLine,
  Settings,
  SpellCheck2,
  Undo2,
  Upload
} from "lucide-react";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
  useParams
} from "react-router-dom";
import { api } from "./lib/api";
import HomePage from "./pages/HomePage";
import CurrentStudyPage from "./pages/CurrentStudyPage";
import ImportPage from "./pages/ImportPage";
import LandingPage from "./pages/LandingPage";
import ManualWordsPage from "./pages/ManualWordsPage";
import StudyPage from "./pages/StudyPage";
import TodayPage from "./pages/TodayPage";
import VocabularyPage from "./pages/VocabularyPage";
import WordDrillPage from "./pages/WordDrillPage";
import SettingsPage from "./pages/SettingsPage";

export const AppContext = createContext(null);

function App() {
  const [status, setStatus] = useState(null);
  const [notice, setNotice] = useState(null);
  const [vocabularyUndo, setVocabularyUndo] = useState(null);
  const [undoingVocabulary, setUndoingVocabulary] = useState(false);
  const [vocabularyRevision, setVocabularyRevision] = useState(0);
  const location = useLocation();
  const isLanding = location.pathname === "/";

  const refreshStatus = async () => {
    try {
      setStatus(await api.status());
    } catch {
      setStatus(null);
    }
  };

  useEffect(() => {
    refreshStatus();
  }, []);

  const showNotice = (message, tone = "success") => {
    setNotice({ message, tone });
    window.setTimeout(() => setNotice(null), 3200);
  };

  const undoVocabularyDelete = async () => {
    if (!vocabularyUndo || undoingVocabulary) return;
    setUndoingVocabulary(true);
    try {
      await api.restoreWord(vocabularyUndo);
      setVocabularyUndo(null);
      setVocabularyRevision((value) => value + 1);
      showNotice("Delete undone");
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setUndoingVocabulary(false);
    }
  };

  return (
    <AppContext.Provider
      value={{
        status,
        refreshStatus,
        showNotice,
        rememberVocabularyDelete: setVocabularyUndo,
        vocabularyRevision
      }}
    >
      <div className={`app-shell ${isLanding ? "app-shell--landing" : ""}`}>
        {!isLanding && (
          <Header
            status={status}
            vocabularyUndo={vocabularyUndo}
            undoingVocabulary={undoingVocabulary}
            onUndoVocabulary={undoVocabularyDelete}
          />
        )}
        <PageTurnFrame>
          <main className="app-main">
            <AppRoutes />
          </main>
        </PageTurnFrame>
        {notice && (
          <div className={`toast toast--${notice.tone}`} role="status">
            {notice.message}
          </div>
        )}
      </div>
    </AppContext.Provider>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/today" element={<TodayPage />} />
      <Route path="/library" element={<HomePage />} />
      <Route path="/current-study" element={<CurrentStudyPage />} />
      <Route path="/import" element={<ImportPage />} />
      <Route path="/passage/:id/review" element={<LegacyReviewRedirect />} />
      <Route path="/passage/:id" element={<StudyPage />} />
      <Route path="/vocabulary" element={<VocabularyPage />} />
      <Route path="/add-words" element={<ManualWordsPage />} />
      <Route path="/word-drill" element={<WordDrillPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/home" element={<Navigate to="/library" replace />} />
      <Route path="*" element={<Navigate to="/today" replace />} />
    </Routes>
  );
}

function LegacyReviewRedirect() {
  const { id } = useParams();
  return <Navigate to={`/import?passage=${id}`} replace />;
}

function Header({
  status,
  vocabularyUndo,
  undoingVocabulary,
  onUndoVocabulary
}) {
  const location = useLocation();
  const onStudyPage = /^\/passage\/[^/]+$/.test(location.pathname);
  const onVocabularyPage = location.pathname === "/vocabulary";
  const onSettingsPage = location.pathname === "/settings";
  const openingFromCover =
    location.pathname === "/today" && Boolean(location.state?.fromLanding);
  return (
    <header
      className={`masthead ${onStudyPage ? "masthead--study" : ""} ${
        onSettingsPage ? "masthead--settings" : ""
      }`}
    >
      <NavLink to="/" className="wordmark" aria-label="EchoFolio cover">
        <span>EchoFolio</span>
      </NavLink>
      {!onSettingsPage && (
        <nav
          className={`main-nav ${
            openingFromCover ? "main-nav--cover-opening" : ""
          }`}
          aria-label="Main navigation"
          aria-hidden={openingFromCover}
        >
          <NavItem to="/today" icon={CalendarDays} label="Today" />
          <NavItem to="/library" icon={FolderOpen} label="Library" />
          <NavItem
            to="/import"
            icon={Upload}
            label="Import"
            activeWhen={(path) => path === "/import" || path.endsWith("/review")}
          />
          <NavItem to="/vocabulary" icon={BookOpenText} label="Vocabulary" />
          <NavItem to="/add-words" icon={PencilLine} label="Add Words" />
          <NavItem to="/word-drill" icon={SpellCheck2} label="Word Drill" />
          <NavItem
            to="/current-study"
            icon={BookMarked}
            label="Current Study"
            accent
            activeWhen={(path) =>
              path === "/current-study" ||
              (path.startsWith("/passage/") && !path.endsWith("/review"))
            }
          />
        </nav>
      )}
      <div className="masthead__right">
        {onVocabularyPage && (
          <button
            type="button"
            className="masthead-undo"
            onClick={onUndoVocabulary}
            disabled={!vocabularyUndo || undoingVocabulary}
            aria-label={
              vocabularyUndo
                ? `Undo delete ${vocabularyUndo.headword}`
                : "Nothing to undo"
            }
            title={
              vocabularyUndo
                ? `Undo delete ${vocabularyUndo.headword}`
                : "Nothing to undo"
            }
          >
            <Undo2 size={18} strokeWidth={1.9} />
          </button>
        )}
        <span
          className={`service-dot ${status?.configured ? "is-ready" : ""}`}
          title={status?.configured ? "API ready" : "API not configured"}
        />
        <NavLink to="/settings" className="settings-link">
          <Settings size={18} />
          <span>API Settings</span>
        </NavLink>
      </div>
    </header>
  );
}

function NavItem({
  to,
  end,
  icon: Icon,
  label,
  accent = false,
  activeWhen
}) {
  const location = useLocation();
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `nav-item ${accent ? "nav-item--current" : ""} ${
          isActive || activeWhen?.(location.pathname) ? "is-active" : ""
        }`
      }
    >
      <Icon size={17} />
      <span>{label}</span>
    </NavLink>
  );
}

function PageTurnFrame({ children }) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const previousPath = useRef(location.pathname);
  const frameRef = useRef(null);
  const from = previousPath.current;
  const to = location.pathname;
  const routeChanged = from !== to;
  const shouldTurn =
    routeChanged && !(from === "/" && to === "/today");
  const direction = getPageDirection(from, to, navigationType);

  useEffect(() => {
    previousPath.current = to;
    if (!routeChanged) return undefined;

    if (shouldTurn) document.documentElement.classList.add("is-page-turning");
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const compactViewport = window.matchMedia("(max-width: 620px)").matches;
    const transitionDuration = reducedMotion
      ? 180
      : compactViewport
        ? 300
        : 640;
    const timer = window.setTimeout(
      () => {
        document.documentElement.classList.remove("is-page-turning");
        const heading = frameRef.current?.querySelector("h1");
        if (heading) {
          heading.setAttribute("tabindex", "-1");
          heading.focus({ preventScroll: true });
          heading.addEventListener(
            "blur",
            () => heading.removeAttribute("tabindex"),
            { once: true }
          );
        }
      },
      shouldTurn ? transitionDuration : 30
    );

    return () => {
      window.clearTimeout(timer);
      document.documentElement.classList.remove("is-page-turning");
    };
  }, [routeChanged, shouldTurn, to]);

  return (
    <div
      ref={frameRef}
      key={to}
      className={`page-turn-frame page-turn-frame--${direction} ${
        shouldTurn ? "is-turning" : ""
      }`}
    >
      <div className="page-turn-frame__content">{children}</div>
    </div>
  );
}

const pageOrder = {
  "/": -1,
  "/today": 0,
  "/library": 1,
  "/import": 2,
  "/vocabulary": 3,
  "/add-words": 4,
  "/word-drill": 5,
  "/current-study": 6,
  "/settings": 7
};

function getPageDirection(from, to, navigationType) {
  const fromIsPassage = from.startsWith("/passage/");
  const toIsPassage = to.startsWith("/passage/");
  if (!fromIsPassage && toIsPassage) return "forward";
  if (fromIsPassage && !toIsPassage) return "backward";
  if (navigationType === "POP" && pageOrder[to] === undefined) return "backward";
  return (pageOrder[to] ?? 2) >= (pageOrder[from] ?? 2)
    ? "forward"
    : "backward";
}

export default App;
