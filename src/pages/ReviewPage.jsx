import { useContext, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AppContext } from "../App";
import FolioFrame from "../components/FolioFrame";
import { api } from "../lib/api";

export default function ReviewPage() {
  const { id } = useParams();
  const [passage, setPassage] = useState(null);
  const [draft, setDraft] = useState(null);
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const { showNotice } = useContext(AppContext);
  const navigate = useNavigate();

  useEffect(() => {
    api
      .passage(id)
      .then((data) => {
        setPassage(data);
        setDraft(toDraft(data));
      })
      .catch((error) => showNotice(error.message, "error"));
  }, [id]);

  const uncertainCount = useMemo(
    () =>
      draft?.segments.reduce(
        (sum, segment) =>
          sum +
      (segment.text.match(/\[(?:待确认|CHECK)\]/g)?.length || 0) +
          (segment.sentences?.filter((sentence) => sentence.uncertain).length ||
            0),
        0
      ) || 0,
    [draft]
  );

  const updateSegment = (index, patch) => {
    setDraft((current) => ({
      ...current,
      segments: current.segments.map((segment, segmentIndex) =>
        segmentIndex === index ? { ...segment, ...patch } : segment
      )
    }));
  };

  const addSegment = () => {
    setDraft((current) => ({
      ...current,
      segments: [
        ...current.segments,
        {
          id: crypto.randomUUID(),
          type: "paragraph",
          speaker: "",
          text: "",
          sentences: []
        }
      ]
    }));
  };

  const removeSegment = (index) => {
    setDraft((current) => ({
      ...current,
      segments: current.segments.filter((_, itemIndex) => itemIndex !== index)
    }));
  };

  const save = async (status = "review") => {
    setSaving(true);
    try {
      const payload = {
        title: draft.title,
        sourceType: draft.sourceType,
        status,
        segments: draft.segments.map(syncSegmentSentences)
      };
      const updated = await api.updatePassage(id, payload);
      setPassage(updated);
      setDraft(toDraft(updated));
      showNotice("Saved");
      return updated;
    } catch (error) {
      showNotice(error.message, "error");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const complete = async () => {
    const updated = await save("review");
    if (!updated) return;
    try {
      await api.completePassage(id);
      showNotice("Review complete");
      navigate(`/passage/${id}`);
    } catch (error) {
      showNotice(error.message, "error");
    }
  };

  const retry = async () => {
    setRetrying(true);
    try {
      const updated = await api.retryPassage(id);
      setPassage(updated);
      setDraft(toDraft(updated));
      showNotice("Text extracted");
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setRetrying(false);
    }
  };

  if (!passage || !draft) return <PageLoading label="Loading" />;

  const currentImage = passage.images[page];

  return (
    <FolioFrame variant="review">
    <div className="review-page page-enter">
      <div className="review-toolbar">
        <Link to="/library" className="back-link">
          <ArrowLeft size={16} />
          Library
        </Link>
        <div className="review-toolbar__status">
          {uncertainCount ? (
            <span className="review-warning">
              <AlertTriangle size={15} />
              {uncertainCount} to check
            </span>
          ) : (
            <span className="review-clean">
              <Check size={15} />
              Ready
            </span>
          )}
          <button
            className="button button--quiet"
            onClick={() => save()}
            disabled={saving}
          >
            <Save size={16} />
            {saving ? "Saving…" : "Save"}
          </button>
          <button className="button button--primary" onClick={complete}>
            Finish
            <ArrowRight size={16} />
          </button>
        </div>
      </div>

      {passage.status === "failed" && (
        <div className="failure-banner">
          <AlertTriangle size={21} />
          <div>
            <strong>Text extraction failed</strong>
            <p>{passage.errorMessage}</p>
          </div>
          <button
            className="button button--secondary"
            onClick={retry}
            disabled={retrying}
          >
            <RefreshCw size={16} className={retrying ? "spin" : ""} />
            {retrying ? "Retrying" : "Retry"}
          </button>
        </div>
      )}

      <div className="review-heading">
        <div>
          <input
            className="review-title-input"
            value={draft.title}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                title: event.target.value
              }))
            }
            aria-label="Title"
          />
        </div>
      </div>

      <div className="review-workspace">
        <section className="image-proof">
          <div className="image-proof__toolbar">
            <span>
              Image {passage.images.length ? page + 1 : 0}/
              {passage.images.length}
            </span>
            <div>
              <button
                className="icon-button"
                onClick={() => setZoom((value) => Math.max(0.7, value - 0.15))}
                aria-label="Zoom out"
              >
                <ZoomOut size={17} />
              </button>
              <span>{Math.round(zoom * 100)}%</span>
              <button
                className="icon-button"
                onClick={() => setZoom((value) => Math.min(2, value + 0.15))}
                aria-label="Zoom in"
              >
                <ZoomIn size={17} />
              </button>
            </div>
          </div>
          <div className="image-proof__canvas">
            {currentImage ? (
              <img
                src={currentImage.originalUrl}
                alt={`Page ${page + 1}`}
                style={{ transform: `scale(${zoom})` }}
              />
            ) : (
              <div className="image-proof__empty">No image</div>
            )}
          </div>
          {passage.images.length > 1 && (
            <div className="image-pagination">
              <button
                className="icon-button"
                onClick={() => setPage((value) => Math.max(0, value - 1))}
                disabled={page === 0}
              >
                <ChevronLeft size={18} />
              </button>
              <div>
                {passage.images.map((image, index) => (
                  <button
                    key={image.id}
                    className={index === page ? "is-active" : ""}
                    onClick={() => setPage(index)}
                  >
                    {index + 1}
                  </button>
                ))}
              </div>
              <button
                className="icon-button"
                onClick={() =>
                  setPage((value) =>
                    Math.min(passage.images.length - 1, value + 1)
                  )
                }
                disabled={page === passage.images.length - 1}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          )}
        </section>

        <section className="proof-editor">
          <div className="proof-editor__header">
            <span>Text</span>
            <select
              value={draft.sourceType}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  sourceType: event.target.value
                }))
              }
              aria-label="Material type"
            >
              <option value="prose">Passage</option>
              <option value="dialogue">Dialogue</option>
              <option value="mixed">Mixed</option>
            </select>
          </div>

          {draft.segments.length ? (
            <div className="segment-editor">
              {draft.segments.map((segment, index) => (
                <div className="segment-edit-row" key={segment.id || index}>
                  <div className="segment-rail">
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <i />
                  </div>
                  <div className="segment-fields">
                    <input
                      className="speaker-input"
                      value={segment.speaker || ""}
                      onChange={(event) =>
                        updateSegment(index, {
                          speaker: event.target.value,
                          type: event.target.value ? "speaker" : "paragraph"
                        })
                      }
                      placeholder="Speaker (optional)"
                      aria-label={`Segment ${index + 1} speaker`}
                    />
                    <textarea
                      value={segment.text}
                      onChange={(event) =>
                        updateSegment(index, { text: event.target.value })
                      }
                      rows={Math.max(3, Math.ceil(segment.text.length / 85))}
                      spellCheck="true"
                      aria-label={`Segment ${index + 1} text`}
                    />
                  </div>
                  <button
                    className="icon-button icon-button--danger segment-delete"
                    onClick={() => removeSegment(index)}
                    aria-label={`Delete segment ${index + 1}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="proof-editor__empty">
              <p>No text yet.</p>
            </div>
          )}

          <button className="add-segment" onClick={addSegment}>
            <Plus size={16} />
            Add segment
          </button>
        </section>
      </div>
    </div>
    </FolioFrame>
  );
}

function toDraft(passage) {
  return {
    title: passage.title,
    sourceType: passage.sourceType,
    segments: passage.segments.map((segment) => ({ ...segment }))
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

function PageLoading({ label }) {
  return (
    <div className="page-loading">
      <LoaderCircle size={25} className="spin" />
      <span>{label}</span>
    </div>
  );
}
