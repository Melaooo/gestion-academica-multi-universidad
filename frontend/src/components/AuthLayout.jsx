import "./AuthLayout.css";

// Pantalla de acceso: tarjeta centrada sobre el lienzo, con el logo y un título.
export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <main className="sga-auth">
      <div className="sga-auth__card">
        <span className="sga-auth__logo" aria-hidden="true">
          SGA
        </span>
        <p className="sga-auth__brand">Berliné · Gestión académica</p>
        <h1 className="sga-auth__title">{title}</h1>
        {subtitle && <p className="sga-auth__subtitle">{subtitle}</p>}
        {children}
      </div>
      {footer && <p className="sga-auth__footer">{footer}</p>}
    </main>
  );
}
