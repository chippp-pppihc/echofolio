export default function FolioFrame({ children, variant = "" }) {
  return (
    <div className={`folio-frame-page ${variant ? `folio-frame-page--${variant}` : ""}`}>
      <section className="folio-frame">
        <div className="folio-frame__rings" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((ring) => (
            <span key={ring} />
          ))}
        </div>
        <div className="folio-frame__paper">{children}</div>
      </section>
    </div>
  );
}
