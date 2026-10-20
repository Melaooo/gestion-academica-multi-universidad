// Tira de métricas: 3 o 4 tarjetas iguales en una fila (2 por fila en teléfono).
// Cada métrica: etiqueta 12 px, valor 24 px, caption 12 px. `tone` colorea solo el valor
// (success, warning, danger) y se usa para un estado, nunca para un cero.
export function MetricStrip({ children, className = "" }) {
  return <div className={`sga-metrics ${className}`.trim()}>{children}</div>;
}

export function Metric({ label, value, caption, tone, loading = false }) {
  return (
    <div className="sga-metric">
      <p className="sga-metric__label">{label}</p>
      {loading ? (
        <>
          <span className="sga-skeleton sga-metric__skeleton" aria-hidden="true" />
          <span className="sga-sr-only">Cargando…</span>
        </>
      ) : (
        <p className={`sga-metric__value sga-num${tone ? ` sga-metric__value--${tone}` : ""}`}>{value}</p>
      )}
      {caption && <p className="sga-metric__caption">{caption}</p>}
    </div>
  );
}
