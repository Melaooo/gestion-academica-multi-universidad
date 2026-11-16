import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

import Icon from "./icons";
import { panelFor, railFor } from "./navigation";
import { Avatar, Notice } from "./ui";
import "./AppShell.css";

// Marco de todas las pantallas autenticadas (frontend/DESIGN.md §5): rail navy con íconos,
// panel blanco con la navegación del contexto y el lienzo. El rail y el panel salen de
// navigation.js; una pantalla puede reemplazar el panel con usePanel().
//
// Props: `session` (con user.email y roles), `onLogout`, `logoutError` (el mensaje si el último
// cierre de sesión no llegó al servidor) y `children`.
// En teléfono el rail y el panel se pliegan a una barra de 48 px con un botón de menú.

const ShellContext = createContext(null);

// Reemplaza el panel mientras el componente que lo llama está montado. `panel` es
// { eyebrow, title, items: [{ label, to, end, active } | { label, disabled }] } o null para el panel por
// defecto. `active` es opcional: si se indica, reemplaza lo que diría la ruta.
export function usePanel(panel) {
  const shell = useContext(ShellContext);
  const setPanel = shell?.setPanel;
  useEffect(() => {
    if (!setPanel) return undefined;
    setPanel(panel);
    return () => setPanel(null);
    // Se compara por contenido: la pantalla suele crear el objeto en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setPanel, JSON.stringify(panel)]);
}

// Título y breadcrumb de la topbar, declarados por la pantalla.
export function usePageTitle(title, breadcrumb) {
  const shell = useContext(ShellContext);
  const setHeader = shell?.setHeader;
  useEffect(() => {
    // El título del documento se fija siempre, haya marco o no (las pruebas de página no lo tienen).
    document.title = title ? `${title} · Berliné` : "Berliné";
    if (!setHeader) return undefined;
    setHeader({ title, breadcrumb });
    return () => setHeader(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setHeader, title, JSON.stringify(breadcrumb)]);
}

export default function AppShell({ session, onLogout, logoutError, children }) {
  const { pathname } = useLocation();
  const [panelOverride, setPanel] = useState(null);
  const [header, setHeader] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const navRef = useRef(null);
  const mainRef = useRef(null);
  const menuButtonRef = useRef(null);
  const firstPath = useRef(pathname);

  const rail = useMemo(() => railFor(session, pathname), [session, pathname]);
  const panel = panelOverride ?? panelFor(session, pathname);
  const context = useMemo(() => ({ setPanel, setHeader }), []);

  // Al navegar, el menú de teléfono se cierra y el foco pasa al contenido (no en la primera carga,
  // donde el navegador ya está al principio del documento).
  useEffect(() => {
    setMenuOpen(false);
    // Si una pantalla ya movió el foco dentro del contenido (su efecto corre antes), se respeta.
    const main = mainRef.current;
    if (firstPath.current !== pathname && main && !main.contains(document.activeElement)) {
      main.focus({ preventScroll: true });
    }
    firstPath.current = pathname;
  }, [pathname]);

  // Menú abierto: el foco entra en la navegación y Escape lo cierra devolviéndolo al botón.
  useEffect(() => {
    if (!menuOpen) return undefined;
    navRef.current?.querySelector("a, button")?.focus();
    function onKeyDown(event) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const user = session?.user;
  const displayName = user?.full_name || user?.name || user?.email || "";

  // Si el cierre de sesión falla, el error ya llega en `logoutError`: aquí no hay más que hacer.
  async function handleLogout() {
    try {
      await onLogout();
    } catch {
      // El marco muestra el aviso.
    }
  }

  return (
    <ShellContext.Provider value={context}>
      <div className={`sga-shell${menuOpen ? " is-menu-open" : ""}`}>
        <a className="sga-skip" href="#sga-content">
          Ir al contenido
        </a>
        <header className="sga-mobilebar">
          <button
            type="button"
            ref={menuButtonRef}
            className="sga-mobilebar__menu"
            aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={menuOpen}
            aria-controls="sga-nav"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Icon name={menuOpen ? "close" : "menu"} />
          </button>
          <span className="sga-mobilebar__title">{header?.title ?? panel?.title ?? "Berliné"}</span>
          <Avatar name={displayName} size="sm" />
        </header>

        <div className="sga-nav" id="sga-nav" ref={navRef}>
          <nav className="sga-rail" aria-label="Secciones">
            <Link to="/" className="sga-rail__logo" aria-label="Inicio">
              SGA
            </Link>
            {rail.map((item) =>
              item.disabled ? (
                <span key={item.label} className="sga-rail__item is-disabled" title="Próximamente" aria-disabled="true">
                  <Icon name={item.icon} />
                  <span>
                    {item.label}
                     <span className="sga-sr-only">(próximamente)</span>
                  </span>
                </span>
              ) : (
                <NavLink
                  key={item.label}
                  to={item.to}
                  className={({ isActive }) => `sga-rail__item${isActive || item.active ? " is-active" : ""}`}
                  aria-current={item.active ? "page" : undefined}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </NavLink>
              ),
            )}
            {onLogout && (
              <button type="button" className="sga-rail__item sga-rail__logout" onClick={handleLogout}>
                <Icon name="logout" />
                <span>Salir</span>
              </button>
            )}
          </nav>

          {panel && (
            <nav className="sga-panel" aria-label={panel.title}>
              <div className="sga-panel__header">
                {panel.eyebrow && <p className="sga-panel__eyebrow">{panel.eyebrow}</p>}
                <p className="sga-panel__title">{panel.title}</p>
              </div>
              <ul className="sga-panel__items">
                {panel.items.map((item) => (
                  <li key={item.label}>
                    {item.disabled ? (
                      <span className="sga-panel__item is-disabled" title="Próximamente" aria-disabled="true">
                        {item.label}
                         <span className="sga-sr-only">(próximamente)</span>
                      </span>
                    ) : item.active !== undefined ? (
                      // El ítem decide si está activo, aunque comparta la ruta con otro.
                      <Link
                        to={item.to}
                        className={`sga-panel__item${item.active ? " is-active" : ""}`}
                        aria-current={item.active ? "page" : undefined}
                      >
                        {item.label}
                      </Link>
                    ) : (
                      <NavLink
                        to={item.to}
                        end={item.end}
                        className={({ isActive }) => `sga-panel__item${isActive ? " is-active" : ""}`}
                      >
                        {item.label}
                      </NavLink>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </div>
        {menuOpen && <button type="button" className="sga-nav__backdrop" aria-label="Cerrar menú" onClick={() => setMenuOpen(false)} />}

        <div className="sga-main" inert={menuOpen || undefined}>
          <div className="sga-topbar">
            <div className="sga-topbar__heading">
              {header?.breadcrumb?.length > 0 && (
                <nav className="sga-breadcrumb" aria-label="Ubicación">
                  <ol>
                    {header.breadcrumb.map((item, index) => (
                      <li key={`${item.label}-${index}`}>
                        {item.to ? <Link to={item.to}>{item.label}</Link> : <span aria-current="page">{item.label}</span>}
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
              <h1 className="sga-topbar__title">{header?.title ?? panel?.title ?? "Berliné"}</h1>
            </div>
            {user && (
              <div className="sga-topbar__user">
                <span className="sga-topbar__name">{displayName}</span>
                <Avatar name={displayName} />
              </div>
            )}
          </div>
          <main className="sga-canvas" id="sga-content" ref={mainRef} tabIndex={-1}>
            {logoutError && (
              <Notice tone="danger" title="No se pudo confirmar el cierre de sesión" className="sga-shell__notice">
                {logoutError}
              </Notice>
            )}
            {children}
          </main>
        </div>
      </div>
    </ShellContext.Provider>
  );
}
