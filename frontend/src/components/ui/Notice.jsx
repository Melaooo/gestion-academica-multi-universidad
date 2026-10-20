// Aviso con barra izquierda y fondo tintado, como «Lista para enviar a Facultad» del Figma.
// `tone`: info (sand), success, warning o danger. Lleva role="alert" solo cuando es un error
// que debe anunciarse; el resto es role="status".
export default function Notice({ tone = "info", title, children, action, className = "", ...props }) {
  return (
    <div
      className={`sga-notice sga-notice--${tone} ${className}`.trim()}
      role={tone === "danger" ? "alert" : "status"}
      {...props}
    >
      <div className="sga-notice__body">
        {title && <p className="sga-notice__title">{title}</p>}
        {children && <div className="sga-notice__text">{children}</div>}
      </div>
      {action && <div className="sga-notice__action">{action}</div>}
    </div>
  );
}
