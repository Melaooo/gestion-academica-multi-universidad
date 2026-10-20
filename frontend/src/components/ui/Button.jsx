import { Link } from "react-router-dom";

import Icon from "../icons";

// Botón del sistema. `variant`: primary (terracotta), secondary (blanco con borde), danger (rojo
// claro, para acciones destructivas) y ghost (sin borde, para acciones dentro de filas).
// `size: lg` es el botón de pie de formulario (40 px). Con `to` se renderiza como enlace.
export default function Button({
  children,
  variant = "primary",
  size = "md",
  pending = false,
  icon,
  to,
  className = "",
  disabled,
  type = "button",
  ...props
}) {
  const classes = `sga-btn sga-btn--${variant} sga-btn--${size} ${className}`.trim();
  const content = (
    <>
      {pending ? <span className="sga-spinner" aria-hidden="true" /> : icon && <Icon name={icon} size={16} />}
      <span>{children}</span>
    </>
  );
  if (to) {
    return (
      <Link to={to} className={classes} aria-disabled={disabled || undefined} {...props}>
        {content}
      </Link>
    );
  }
  return (
    <button type={type} className={classes} disabled={disabled || pending} aria-busy={pending || undefined} {...props}>
      {content}
    </button>
  );
}
