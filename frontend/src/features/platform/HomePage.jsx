import { Link, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { ROLE_NAMES } from "./session";

// Inicio de un usuario institucional (E1-10), con la opción de cerrar sesión (E1-11).
// El Admin de Universidad tiene además los enlaces a su universidad (E1-05 y E1-09), a las
// facultades y al registro de usuarios (E1-25), y el Admin de Facultad el enlace a su
// facultad (E1-20).
export default function HomePage() {
  const { session, setSession } = useOutletContext();
  const { email, university, roles, faculty } = session.user;

  async function handleLogout() {
    await apiFetch("/api/accounts/logout/", { method: "POST" });
    setSession({ authenticated: false });
  }

  return (
    <section>
      <h2>{university.name}</h2>
      <p>Sesión iniciada como {email}</p>
      <p>Roles: {roles.map((role) => ROLE_NAMES[role] ?? role).join(", ") || "ninguno"}</p>
      {roles.includes("university_admin") && (
        <nav>
          <Link to="/mi-universidad">Mi universidad</Link> · <Link to="/facultades">Facultades</Link> ·{" "}
          <Link to="/usuarios/nuevo">Registrar usuario</Link>
        </nav>
      )}
      {roles.includes("faculty_admin") && (
        <nav>
          <Link to="/mi-facultad">Mi facultad{faculty && `: ${faculty.name}`}</Link>
        </nav>
      )}
      <p>
        <button type="button" onClick={handleLogout}>
          Cerrar sesión
        </button>
      </p>
    </section>
  );
}
