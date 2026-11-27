import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";

export default function LandingPage() {
  const [opening, setOpening] = useState(false);
  const navigate = useNavigate();

  const openDesk = () => {
    if (opening) return;
    setOpening(true);
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    window.setTimeout(
      () => navigate("/today", { state: { fromLanding: true } }),
      reduceMotion ? 30 : 150
    );
  };

  return (
    <div className={`landing-page ${opening ? "is-opening" : ""}`}>
      <div className="landing-prop landing-prop--folder" aria-hidden="true" />
      <div className="landing-prop landing-prop--dots" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="landing-prop landing-prop--left-paper" aria-hidden="true">
        <span className="landing-paperclip" />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="landing-prop landing-prop--right-paper" aria-hidden="true">
        <span />
      </div>
      <div className="landing-prop landing-prop--pencil" aria-hidden="true" />
      <main className="landing-desk">
        <div className="landing-book" aria-label="EchoFolio learning folio">
          <div className="landing-book__pages" />
          <div className="landing-book__back" />
          <div className="landing-book__tabs" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <section className="landing-book__cover">
            <div className="landing-book__spine" aria-hidden="true" />
            <div className="landing-book__imprint">
              <h1>EchoFolio</h1>
            </div>
            <button
              type="button"
              className="button button--primary button--large landing-open"
              onClick={openDesk}
              disabled={opening}
            >
              <span>{opening ? "Opening…" : "Open your desk"}</span>
              <ArrowRight size={18} />
            </button>
          </section>
        </div>
      </main>
    </div>
  );
}
