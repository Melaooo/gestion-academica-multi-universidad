import { Link, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";

// Inicio del área de administración de la plataforma (E1-01 y E1-02).
export default function SuperadminPage() {
  const { session, setSession } = useOutletContext();

  async function handleLogout() {
    await apiFetch("/api/accounts/superadmin/logout/", { method: "POST" });
    setSession({ authenticated: false });
  }

  return (
    <section>
      <p>Sesión iniciada como {session.user.email}</p>
      <nav>
        <Link to="/superadmin/universidades">Universidades</Link>
      </nav>
      <p>
        <button type="button" onClick={handleLogout}>
          Cerrar sesión
        </button>
      </p>
    </section>
  );
}
