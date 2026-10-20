// Tarjeta blanca de radio 12: borde mist claro y sombra suave. `title` va como h2 (16 px),
// `meta` a su derecha en 12 px gris y `actions` como botones en la cabecera.
// `flush` quita el padding para que una tabla ocupe toda la tarjeta.
export default function Card({ title, meta, actions, children, flush = false, as: Tag = "section", className = "", ...props }) {
  return (
    <Tag className={`sga-card${flush ? " sga-card--flush" : ""} ${className}`.trim()} {...props}>
      {(title || actions) && (
        <header className="sga-card__header">
          <div>
            {title && <h2 className="sga-card__title">{title}</h2>}
            {meta && <p className="sga-card__meta">{meta}</p>}
          </div>
          {actions && <div className="sga-card__actions">{actions}</div>}
        </header>
      )}
      {children}
    </Tag>
  );
}
