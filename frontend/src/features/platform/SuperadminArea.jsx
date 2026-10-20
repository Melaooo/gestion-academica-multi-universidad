import { useEffect, useRef } from "react";
import { Navigate, Outlet, useLocation, useOutletContext } from "react-router-dom";

import { CONTENT_ID, focusContent } from "./components/contentFocus";
import SuperadminApiProvider from "./hooks/SuperadminApiProvider";
import { isSuperadmin } from "./session";
import "./platform.css";

// Al cambiar de pantalla dentro del área, el foco pasa al contenido nuevo.
function FocusOnNavigation() {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    focusContent();
  }, [pathname]);
  return null;
}

// Área de administración de la plataforma: solo entra un SuperAdmin. Las pantallas van dentro
// del marco (AppShell) y reciben la misma sesión con useOutletContext().
export default function SuperadminArea() {
  const context = useOutletContext();

  if (!isSuperadmin(context.session)) {
    return <Navigate to="/superadmin/login" replace />;
  }

  return (
    <SuperadminApiProvider>
      <FocusOnNavigation />
      <div id={CONTENT_ID} className="sga-platform-content" tabIndex={-1}>
        <Outlet context={context} />
      </div>
    </SuperadminApiProvider>
  );
}
