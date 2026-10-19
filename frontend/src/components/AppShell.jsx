import { NavLink } from "react-router-dom";

import Icon from "./icons";
import "./AppShell.css";

// Marco de las pantallas institucionales según el Figma (J2 · Propuesta y aprobación del
// syllabus): barra de íconos, panel de navegación de la sección y el contenido de la pantalla.
//
// - `rail`: secciones de la barra de íconos, { label, icon, to } o { label, icon, disabled }.
//   `active` marca la sección actual aunque la ruta no coincida exactamente.
// - `panel`: { eyebrow, title, items }, con items { label, to, end } o { label, disabled }.
// - `onLogout`: si viene, la barra muestra el botón para cerrar sesión.
// - `children`: la pantalla, que trae su propia barra superior (OrgTopbar).
export default function AppShell({ rail, panel, onLogout, children }) {
  return (
    <div className="shell">
      <nav className="shell-rail" aria-label="Secciones">
        <span className="shell-logo">SGA</span>
        {rail.map((item) =>
          item.disabled ? (
            <span key={item.label} className="shell-rail-item is-disabled" title="Próximamente">
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </span>
          ) : (
            <NavLink
              key={item.label}
              to={item.to}
              className={({ isActive }) => `shell-rail-item${isActive || item.active ? " is-active" : ""}`}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ),
        )}
        {onLogout && (
          <button type="button" className="shell-rail-item shell-logout" onClick={onLogout}>
            <Icon name="logout" />
            <span>Salir</span>
          </button>
        )}
      </nav>

      {panel && (
        <nav className="shell-panel" aria-label={panel.title}>
          <div className="shell-panel-header">
            <p className="shell-panel-eyebrow">{panel.eyebrow}</p>
            <p className="shell-panel-title">{panel.title}</p>
          </div>
          <ul className="shell-panel-items">
            {panel.items.map((item) => (
              <li key={item.label}>
                {item.disabled ? (
                  <span className="shell-panel-item is-disabled" title="Próximamente">
                    {item.label}
                  </span>
                ) : (
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => `shell-panel-item${isActive ? " is-active" : ""}`}
                  >
                    {item.label}
                  </NavLink>
                )}
              </li>
            ))}
          </ul>
        </nav>
      )}

      <div className="shell-main">{children}</div>
    </div>
  );
}
