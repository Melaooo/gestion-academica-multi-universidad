import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useOutletContext } from "react-router-dom";

import useSuperadminApi from "../hooks/useSuperadminApi";
import { adminError } from "./adminErrors";
import { Alert, Brand, Button, Icon } from "./ui";

export default function SuperadminLayout() {
  const { request, isActive } = useSuperadminApi();
  const { pathname } = useLocation();
  const previousPath = useRef(pathname);
  const context = useOutletContext();
  const { session, setSession } = context;
  const [menuOpen, setMenuOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const submitting = useRef(false);
  const menuButton = useRef(null);
  const drawer = useRef(null);
  const closeButton = useRef(null);
  const returnToContent = useRef(false);

  function closeMenu(content = false) {
    returnToContent.current = content;
    setMenuOpen(false);
  }

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    function resized() {
      if (window.innerWidth >= 1024) closeMenu(true);
    }
    window.addEventListener("resize", resized);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("resize", resized);
      const target = returnToContent.current ? document.getElementById("sa-content") : menuButton.current;
      target?.focus();
      returnToContent.current = false;
    };
  }, [menuOpen]);

  function handleMenuKey(event) {
    if (!menuOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    } else if (event.key === "Tab") {
      const controls = [...drawer.current.querySelectorAll('a[href], button:not(:disabled)')];
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement))) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement))) {
        event.preventDefault(); first?.focus();
      }
    }
  }

  useEffect(() => {
    if (previousPath.current !== pathname) {
      previousPath.current = pathname;
      closeMenu(true);
      document.getElementById("sa-content")?.focus();
    }
  }, [pathname]);

  function handleNavigation() {
    closeMenu(true);
    // Al ocultar el menú móvil, el foco sigue en el contenido y no en un enlace oculto.
    document.getElementById("sa-content")?.focus();
  }

  async function handleLogout() {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      await request("/api/accounts/superadmin/logout/", { method: "POST" }, { notifyExpiry: false });
      setSession({ authenticated: false });
    } catch (err) {
      if (!isActive()) return;
      setError(adminError(err, "No se pudo cerrar la sesión. Comprueba tu conexión e intenta nuevamente."));
    } finally {
      submitting.current = false;
      if (isActive()) setPending(false);
    }
  }

  const pageLabel = pathname === "/superadmin" ? "Inicio"
    : pathname.endsWith("/administradores/nuevo") ? "Registrar administrador"
    : pathname.endsWith("/editar") ? "Editar universidad"
    : pathname.endsWith("/nueva") ? "Registrar universidad" : "Universidades";
  const initials = session.user.email.slice(0, 2).toUpperCase();
  const logoutButton = (variant) => <Button variant={variant} pending={pending} onClick={handleLogout}><Icon name="logout" />{pending ? "Cerrando sesión…" : "Cerrar sesión"}</Button>;

  return (
    <div className="sa-shell bo-shell">
      <a className="sa-skip-link" href="#sa-content">Saltar al contenido</a>
      <div className="bo-drawer-scrim" data-open={menuOpen} aria-hidden="true" onClick={() => closeMenu()} />
      <aside ref={drawer} id="sa-drawer" className="sa-sidebar bo-sidebar" data-open={menuOpen}
        role={menuOpen ? "dialog" : undefined} aria-modal={menuOpen || undefined} aria-label={menuOpen ? "Navegación SuperAdmin" : undefined}
        onKeyDown={handleMenuKey}>
        <div className="bo-sidebar-heading">
          <Link to="/superadmin" className="sa-brand-link" onClick={handleNavigation} aria-label="Berliné, inicio de SuperAdmin"><Brand ocean /></Link>
          {menuOpen && <button ref={closeButton} type="button" className="bo-mobilebar__btn" aria-label="Cerrar menú" onClick={() => closeMenu()}><Icon name="close" /></button>}
        </div>
        <nav id="sa-navigation" aria-label="Administración de la plataforma" className={`sa-navigation bo-nav ${menuOpen ? "is-open" : ""}`}>
          <p className="sa-nav-label bo-nav-group-label">Plataforma</p>
          <NavLink to="/superadmin" end className="bo-nav-item" onClick={handleNavigation}><Icon name="home" />Inicio</NavLink>
          <NavLink to="/superadmin/universidades" className="bo-nav-item" onClick={handleNavigation}><Icon name="university" />Universidades</NavLink>
        </nav>
        <p className="sa-sidebar-note bo-sr-only">Administración académica<br />multiuniversidad</p>
        {menuOpen && <div className="bo-drawer__user">
          <div className="bo-drawer-account"><span className="bo-avatar" aria-hidden="true">{initials}</span><div><span className="bo-drawer-email">{session.user.email}</span><span className="bo-drawer-role">SuperAdmin</span></div></div>
          {error && <Alert title="No se pudo confirmar el cierre de sesión">{error}</Alert>}
          {logoutButton("glass")}
        </div>}
      </aside>
      <div className="sa-workspace bo-main" inert={menuOpen || undefined}>
        <div className="bo-mobilebar">
          <button ref={menuButton} type="button" className="sa-menu-toggle bo-mobilebar__btn" aria-label="Menú" aria-expanded={menuOpen} aria-controls="sa-navigation" onClick={() => setMenuOpen(!menuOpen)}><Icon name="menu" /></button>
          <span className="bo-mobilebar-title">{pageLabel}</span><span className="bo-avatar" aria-label={session.user.email}>{initials}</span>
        </div>
        <header className="sa-topbar bo-topbar">
          <span className="sa-area-label bo-area-label">Administración de la plataforma</span>
          <div className="sa-account bo-user">
            <div className="bo-user-pill"><span className="sa-avatar bo-avatar" aria-hidden="true">{initials}</span><span className="bo-user-pill__email">{session.user.email}</span><span className="bo-user-pill__role">SuperAdmin</span></div>
            {!menuOpen && logoutButton("subtle")}
          </div>
        </header>
        <main id="sa-content" className="sa-content bo-page" tabIndex={-1}>
          {error && !menuOpen && <Alert title="No se pudo confirmar el cierre de sesión">{error}</Alert>}
          <Outlet context={context} />
        </main>
      </div>
    </div>
  );
}
