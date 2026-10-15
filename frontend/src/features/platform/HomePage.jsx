import { useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { ROLE_NAMES } from "./session";

// Inicio de un usuario institucional (E1-10), con la opción de cerrar sesión (E1-11).
export default function HomePage() {
  const { session, setSession } = useOutletContext();
  const { email, university, roles } = session.user;

  async function handleLogout() {
    await apiFetch("/api/accounts/logout/", { method: "POST" });
    setSession({ authenticated: false });
  }

  return (
    <section>
      <h2>{university.name}</h2>
      <p>Sesión iniciada como {email}</p>
      <p>Roles: {roles.map((role) => ROLE_NAMES[role] ?? role).join(", ") || "ninguno"}</p>
      <p>
        <button type="button" onClick={handleLogout}>
          Cerrar sesión
        </button>
      </p>
    </section>
  );
}
