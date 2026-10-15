import { Navigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { isSuperadmin } from "./session";

// Área de administración de la plataforma. Por ahora solo permite cerrar sesión (E1-02);
// las funciones de universidades llegan con E1-03 y E1-04.
export default function SuperadminPage() {
  const { session, setSession } = useOutletContext();

  if (!isSuperadmin(session)) {
    return <Navigate to="/superadmin/login" replace />;
  }

  async function handleLogout() {
    await apiFetch("/api/accounts/superadmin/logout/", { method: "POST" });
    setSession({ authenticated: false });
  }

  return (
    <section>
      <p>Sesión iniciada como {session.user.email}</p>
      <button type="button" onClick={handleLogout}>
        Cerrar sesión
      </button>
    </section>
  );
}
