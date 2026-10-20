import Button from "./Button";

// Estados de un bloque. Los tres conservan el marco de la tarjeta o la tabla donde están.

// Vacío: marco punteado y una frase; `action` opcional ({ label, to | onClick }).
export function EmptyState({ title, children, action, className = "" }) {
  return (
    <div className={`sga-empty ${className}`.trim()}>
      {title && <p className="sga-empty__title">{title}</p>}
      {children && <p className="sga-empty__text">{children}</p>}
      {action && (
        <Button variant="secondary" to={action.to} onClick={action.onClick} className="sga-empty__action">
          {action.label}
        </Button>
      )}
    </div>
  );
}

// Cargando: barras grises del tamaño real de una fila, sin brillo ni movimiento.
export function LoadingRows({ rows = 3, columns = 3, label = "Cargando…" }) {
  return (
    <div className="sga-loading" role="status" aria-live="polite">
      <span className="sga-sr-only">{label}</span>
      {Array.from({ length: rows }, (_, row) => (
        <div className="sga-loading__row" key={row} aria-hidden="true">
          {Array.from({ length: columns }, (_, cell) => (
            <span className="sga-skeleton" key={cell} />
          ))}
        </div>
      ))}
    </div>
  );
}

// Error dentro del bloque, con la opción de reintentar.
export function ErrorBlock({ message = "No se pudieron cargar los datos.", onRetry, className = "" }) {
  return (
    <div className={`sga-error ${className}`.trim()} role="alert">
      <p className="sga-error__text">{message}</p>
      {onRetry && (
        <Button variant="secondary" icon="refresh" onClick={onRetry}>
          Reintentar
        </Button>
      )}
    </div>
  );
}
