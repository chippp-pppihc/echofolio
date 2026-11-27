import { useContext, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Save,
  ShieldCheck,
  Volume2,
  WalletCards
} from "lucide-react";
import { Link } from "react-router-dom";
import { AppContext } from "../App";
import { api } from "../lib/api";

export default function SettingsPage() {
  const [form, setForm] = useState(null);
  const [usage, setUsage] = useState(null);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const { showNotice, refreshStatus } = useContext(AppContext);

  useEffect(() => {
    Promise.all([api.settings(), api.usage()])
      .then(([settings, usageData]) => {
        setForm(settings);
        setUsage(usageData);
      })
      .catch((error) => showNotice(error.message, "error"));
  }, []);

  const update = (key, value) =>
    setForm((current) => ({ ...current, [key]: value }));

  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.saveSettings({
        ...form,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {})
      });
      setForm(saved);
      setApiKey("");
      await refreshStatus();
      showNotice("Settings saved");
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      setSaving(false);
    }
  };

  if (!form || !usage) {
    return (
      <div className="page-loading">
        <LoaderCircle size={24} className="spin" />
        <span>Loading</span>
      </div>
    );
  }

  const budgetPercent = Math.min(
    100,
    (usage.estimatedCny / Number(form.monthlyBudget || 10)) * 100
  );

  return (
    <div className="settings-page page-enter">
      <div className="page-heading-row">
        <div className="settings-heading-copy">
          <Link className="settings-back-to-today" to="/today">
            <ArrowLeft size={15} />
            Back
          </Link>
          <h1>Settings</h1>
        </div>
        <span
          className={`settings-state ${
            form.hasApiKey ? "is-ready" : "needs-key"
          }`}
        >
          {form.hasApiKey ? (
            <CheckCircle2 size={17} />
          ) : (
            <AlertTriangle size={17} />
          )}
          {form.hasApiKey ? "API ready" : "API Key required"}
        </span>
      </div>

      <div className="settings-grid">
        <section className="settings-section settings-section--wide">
          <div className="settings-section__heading">
            <span className="settings-icon">
              <KeyRound size={20} />
            </span>
            <div>
              <h2>Model Studio</h2>
            </div>
          </div>
          <div className="settings-fields">
            <div className="field field--full">
              <label htmlFor="api-host">API Host</label>
              <input
                id="api-host"
                value={form.apiHost}
                onChange={(event) => update("apiHost", event.target.value)}
              />
            </div>
            <div className="field field--full">
              <label htmlFor="api-key">
                API Key
                {form.hasApiKey && <span>Saved</span>}
              </label>
              <div className="secret-input">
                <input
                  id="api-key"
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={
                    form.hasApiKey ? "••••••••••••••••" : "sk-ws-..."
                  }
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((value) => !value)}
                  aria-label={showKey ? "Hide API Key" : "Show API Key"}
                >
                  {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              <small>
                <a
                  className="inline-doc-link"
                  href="https://help.aliyun.com/zh/model-studio/get-api-key/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Get an API Key
                </a>
              </small>
            </div>
            <div className="field">
              <label htmlFor="vision-model">Image model</label>
              <input
                id="vision-model"
                value={form.visionModel}
                onChange={(event) => update("visionModel", event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="text-model">Context model</label>
              <input
                id="text-model"
                value={form.textModel}
                onChange={(event) => update("textModel", event.target.value)}
              />
            </div>
          </div>
          <div className="security-note">
            <ShieldCheck size={17} />
            Stored locally in `.env.local`.
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section__heading">
            <span className="settings-icon settings-icon--voice">
              <Volume2 size={20} />
            </span>
            <div>
              <h2>Voice</h2>
            </div>
          </div>
          <div className="settings-fields settings-fields--stack">
            <div className="field">
              <label htmlFor="voice-locale">Accent</label>
              <select
                id="voice-locale"
                value={form.defaultVoiceLocale}
                onChange={(event) =>
                  update("defaultVoiceLocale", event.target.value)
                }
              >
                <option value="en-US">American</option>
                <option value="en-GB">British</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="default-rate">Speed</label>
              <select
                id="default-rate"
                value={form.defaultRate}
                onChange={(event) =>
                  update("defaultRate", Number(event.target.value))
                }
              >
                {[0.75, 0.9, 1, 1.1, 1.25].map((rate) => (
                  <option value={rate} key={rate}>
                    {rate}×
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section__heading">
            <span className="settings-icon settings-icon--budget">
              <WalletCards size={20} />
            </span>
            <div>
              <h2>Usage</h2>
            </div>
          </div>
          <div className="budget-number">
            <span>¥</span>
            <strong>{usage.estimatedCny.toFixed(2)}</strong>
            <small>/ ¥{Number(form.monthlyBudget).toFixed(0)}</small>
          </div>
          <div className="budget-track">
            <span style={{ width: `${budgetPercent}%` }} />
          </div>
          <div className="usage-details">
            <span>{usage.requestCount} requests</span>
            <span>
              {(usage.promptTokens + usage.completionTokens).toLocaleString()}{" "}
              tokens
            </span>
          </div>
          <div className="field budget-field">
            <label htmlFor="monthly-budget">Monthly budget</label>
            <div>
              <span>¥</span>
              <input
                id="monthly-budget"
                type="number"
                min="1"
                step="1"
                value={form.monthlyBudget}
                onChange={(event) =>
                  update("monthlyBudget", Number(event.target.value))
                }
              />
            </div>
          </div>
        </section>
      </div>

      <div className="settings-save-bar">
        <button
          className="button button--primary button--large"
          onClick={save}
          disabled={saving}
        >
          {saving ? (
            <LoaderCircle size={18} className="spin" />
          ) : (
            <Save size={18} />
          )}
          {saving ? "Saving" : "Save"}
        </button>
      </div>
    </div>
  );
}
