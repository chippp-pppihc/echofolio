import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ImagePlus,
  KeyRound,
  X
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AppContext } from "../App";
import FolioFrame from "../components/FolioFrame";
import { ApiError, api } from "../lib/api";

export default function ImportPage() {
  const [files, setFiles] = useState([]);
  const [title, setTitle] = useState("");
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [stage, setStage] = useState(0);
  const [passage, setPassage] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const preferredTitleRef = useRef("");
  const { status, showNotice } = useContext(AppContext);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const passageId = searchParams.get("passage");

  useEffect(
    () => () => {
      files.forEach((item) => URL.revokeObjectURL(item.preview));
    },
    [files]
  );

  useEffect(() => {
    if (!passageId) {
      preferredTitleRef.current = "";
      setTitle("");
      setPassage(null);
      setDraft(null);
      setStage(0);
      return;
    }
    api
      .passage(passageId)
      .then((data) => {
        setPassage(data);
        setDraft(toDraft(data));
        setTitle(preferredTitleRef.current.trim() || data.title || "");
      })
      .catch((error) => showNotice(error.message, "error"));
  }, [passageId]);

  const addFiles = (fileList) => {
    const incoming = [...fileList]
      .filter((file) =>
        ["image/jpeg", "image/png", "image/webp"].includes(file.type)
      )
      .slice(0, Math.max(0, 6 - files.length))
      .map((file) => ({
        id: crypto.randomUUID(),
        file,
        preview: URL.createObjectURL(file)
      }));
    setFiles((current) => [...current, ...incoming]);
  };

  const removeFile = (id) => {
    setFiles((current) => {
      const item = current.find((entry) => entry.id === id);
      if (item) URL.revokeObjectURL(item.preview);
      return current.filter((entry) => entry.id !== id);
    });
  };

  const updateSegment = (index, patch) => {
    setDraft((current) => ({
      ...current,
      segments: current.segments.map((segment, segmentIndex) =>
        segmentIndex === index ? { ...segment, ...patch } : segment
      )
    }));
  };

  const completeReview = async () => {
    if (!passage || !draft) return;
    setSaving(true);
    try {
      await api.updatePassage(passage.id, {
        title: title.trim() || passage.title,
        sourceType: passage.sourceType || "prose",
        status: "review",
        segments: draft.segments.map(syncSegmentSentences)
      });
      await api.completePassage(passage.id);
      navigate(`/passage/${passage.id}`);
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const submit = async () => {
    if (!status?.configured) {
      showNotice("Add your API Key first", "error");
      return;
    }
    if (!files.length) {
      showNotice("Choose at least one image", "error");
      return;
    }
    const requestedTitle = title.trim();
    preferredTitleRef.current = requestedTitle;
    const formData = new FormData();
    formData.append("title", requestedTitle);
    files.forEach((item) => formData.append("images", item.file));
    setSubmitting(true);
    setStage(1);
    const timer = window.setTimeout(() => setStage(2), 1800);
    try {
      const importedPassage = await api.importPassage(formData);
      const resolvedPassage =
        requestedTitle && importedPassage.title !== requestedTitle
          ? await api.renamePassage(importedPassage.id, requestedTitle)
          : importedPassage;
      window.clearTimeout(timer);
      setStage(3);
      setPassage(resolvedPassage);
      setDraft(toDraft(resolvedPassage));
      setTitle(requestedTitle || resolvedPassage.title || "");
      setSubmitting(false);
      navigate(`/import?passage=${resolvedPassage.id}`, { replace: true });
    } catch (error) {
      window.clearTimeout(timer);
      const failedPassage = error instanceof ApiError && error.body?.passage;
      if (failedPassage) {
        showNotice(`Images saved. ${error.message}`, "error");
        setPassage(failedPassage);
        setDraft(null);
        setSubmitting(false);
      } else {
        showNotice(error.message, "error");
        setSubmitting(false);
        setStage(0);
      }
    }
  };

  return (
    <FolioFrame variant="import">
    <div className="import-page page-enter">
      <Link to="/library" className="back-link">
        <ArrowLeft size={16} />
        Library
      </Link>

      <div className="import-heading">
        <h1>Import</h1>
      </div>

      {!status?.configured && (
        <div className="setup-banner">
          <KeyRound size={21} />
          <div>
            <strong>API Key required</strong>
          </div>
          <Link className="button button--secondary" to="/settings">
            Settings
            <ArrowRight size={16} />
          </Link>
        </div>
      )}

      <div className="import-workspace">
        <section className="upload-column">
          <div className="import-title-strip">
            <label htmlFor="material-title">Title</label>
            <input
              id="material-title"
              value={title}
              autoComplete="off"
              onChange={(event) => {
                preferredTitleRef.current = event.target.value;
                setTitle(event.target.value);
              }}
              placeholder="Material title"
            />
            <button
              type="button"
              className="import-confirm-button"
              onClick={submit}
              disabled={submitting || !files.length || !status?.configured}
              aria-label={submitting ? "Processing" : "Confirm import"}
              title={submitting ? "Processing" : "Confirm import"}
            >
              {submitting ? <LoadingDots /> : <Check size={22} />}
            </button>
          </div>

          <label
            className={`drop-zone ${dragging ? "is-dragging" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              addFiles(event.dataTransfer.files);
            }}
          >
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(event) => addFiles(event.target.files)}
            />
            <span className="drop-zone__icon">
              <ImagePlus size={29} />
            </span>
            <strong>Add images</strong>
            <small>Choose or drop</small>
          </label>

          {files.length > 0 && (
            <div className="upload-list" aria-label="Selected images">
              {files.map((item) => (
                <article className="upload-item" key={item.id}>
                  <div className="upload-item__preview">
                    <img src={item.preview} alt="" />
                    <button
                      type="button"
                      className="upload-item__remove"
                      onClick={() => removeFile(item.id)}
                      aria-label={`Remove ${item.file.name}`}
                    >
                      <X size={12} />
                    </button>
                  </div>
                  <strong title={item.file.name}>{item.file.name}</strong>
                </article>
              ))}
            </div>
          )}
        </section>

        <aside className={`import-options ${draft ? "has-result" : ""}`}>
          {draft && (
            <InlineProofEditor
              draft={draft}
              saving={saving}
              onUpdateSegment={updateSegment}
              onComplete={completeReview}
            />
          )}
        </aside>
      </div>

      {submitting &&
        createPortal(<ProcessingOverlay stage={stage} />, document.body)}
    </div>
    </FolioFrame>
  );
}

function InlineProofEditor({
  draft,
  saving,
  onUpdateSegment,
  onComplete
}) {
  return (
    <section className="import-proof-editor" aria-label="Extracted text">
      <div className="import-proof-scroll">
        {draft.segments.length ? (
          draft.segments.map((segment, index) => (
            <div
              className="import-proof-segment"
              key={segment.id || index}
            >
              <span className="import-proof-index">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="import-proof-fields">
                <input
                  value={segment.speaker || ""}
                  onChange={(event) =>
                    onUpdateSegment(index, {
                      speaker: event.target.value,
                      type: event.target.value ? "speaker" : "paragraph"
                    })
                  }
                  placeholder="Optional"
                  aria-label={`Segment ${index + 1} optional speaker`}
                />
                <AutoGrowTextarea
                  value={segment.text}
                  onChange={(event) =>
                    onUpdateSegment(index, { text: event.target.value })
                  }
                  spellCheck="true"
                  aria-label={`Segment ${index + 1} text`}
                />
              </div>
            </div>
          ))
        ) : (
          <p className="import-proof-empty">No text yet.</p>
        )}
      </div>

      <footer className="import-proof-footer">
        <button
          type="button"
          className="import-proof-complete"
          onClick={onComplete}
          disabled={saving || !draft.segments.length}
          aria-label={saving ? "Saving" : "Confirm text"}
          title={saving ? "Saving" : "Confirm text"}
        >
          {saving ? <LoadingDots /> : <ArrowRight size={22} />}
        </button>
      </footer>
    </section>
  );
}

function AutoGrowTextarea({ value, ...props }) {
  const textareaRef = useRef(null);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    textarea.style.height = `${textarea.scrollHeight + 2}px`;
  }, [value]);

  return (
    <textarea
      {...props}
      ref={textareaRef}
      value={value}
      rows={3}
    />
  );
}

function ProcessingOverlay({ stage }) {
  const steps = [
    "Saving images",
    "Preparing pages",
    "Extracting text",
    "Preparing review"
  ];
  return (
    <div className="processing-overlay" role="status" aria-live="polite">
      <section className="processing-sheet">
        <h2>{steps[Math.min(stage, steps.length - 1)]}</h2>
        <LoadingDots />
        <p>Keep this page open.</p>
      </section>
    </div>
  );
}

function LoadingDots() {
  return (
    <span className="loading-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function toDraft(passage) {
  return {
    segments: (passage.segments || []).map((segment) => ({ ...segment }))
  };
}

function splitSentences(text) {
  return String(text)
    .trim()
    .split(/(?<=[.!?])\s+(?=["'A-Z])/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function syncSegmentSentences(segment) {
  const oldByEnglish = new Map(
    (segment.sentences || []).map((sentence) => [
      sentence.english.trim(),
      sentence
    ])
  );
  const sentences = splitSentences(segment.text).map((english) => {
    const old = oldByEnglish.get(english);
    return old
      ? { ...old, english }
      : {
          id: crypto.randomUUID(),
          english,
          chinese: "",
          translationStatus: "needs_update",
          uncertain:
            english.includes("[待确认]") || english.includes("[CHECK]")
        };
  });
  return { ...segment, sentences };
}
