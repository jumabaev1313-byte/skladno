export default function Loading() {
  return (
    <div className="grid" style={{ gap: 16 }} aria-busy="true" aria-live="polite">
      <div className="card card-pad">
        <div className="skeleton" style={{ width: 180, height: 22, marginBottom: 10 }} />
        <div className="skeleton" style={{ width: "60%", height: 14 }} />
      </div>
      <div className="stats">
        {[0, 1, 2, 3].map((i) => (
          <div className="card card-pad" key={i}>
            <div className="skeleton" style={{ width: "50%", height: 12, marginBottom: 12 }} />
            <div className="skeleton" style={{ width: "35%", height: 26 }} />
          </div>
        ))}
      </div>
      <div className="card card-pad">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 0" }}>
            <div className="skeleton" style={{ width: "45%", height: 14 }} />
            <div className="skeleton" style={{ width: "20%", height: 14 }} />
            <div className="skeleton" style={{ width: "15%", height: 14 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
