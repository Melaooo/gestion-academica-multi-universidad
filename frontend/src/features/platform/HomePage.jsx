import { Link, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { ROLE_NAMES } from "./session";

// Inicio de un usuario institucional (E1-10), con la opción de cerrar sesión (E1-11).
// El Admin de Universidad tiene además los enlaces a su universidad (E1-05 y E1-09), a las
// facultades, a sus usuarios (E1-25 y E1-26) y a los períodos académicos (E2-01 a E2-04),
// el Admin de Facultad el enlace a su facultad (E1-20), y el Admin de Carrera el enlace a su
// carrera (E1-21), a sus cursos (E2-06), a sus secciones (E2-12) y a las propuestas que debe
// revisar (E3-07). El Profesor y el Alumno tienen el enlace a sus cursos, con el syllabus y el
// cronograma de cada uno (E3), y el Profesor además a sus secciones (E2-20).
export default function HomePage() {
  const { session, setSession } = useOutletContext();
  const { email, university, roles, faculty, program } = session.user;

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
          <Link to="/usuarios">Usuarios</Link> · <Link to="/periodos">Períodos académicos</Link>
        </nav>
      )}
      {roles.includes("faculty_admin") && (
        <nav>
          <Link to="/mi-facultad">Mi facultad{faculty && `: ${faculty.name}`}</Link>
        </nav>
      )}
      {roles.includes("program_admin") && (
        <nav>
          <Link to="/mi-carrera">Mi carrera{program && `: ${program.name}`}</Link> · <Link to="/cursos">Cursos</Link> ·{" "}
          <Link to="/secciones">Secciones</Link> · <Link to="/coordinacion/por-aprobar">Syllabus por aprobar</Link>
        </nav>
      )}
      {roles.includes("professor") && (
        <nav>
          <Link to="/mis-cursos">Mis cursos</Link> · <Link to="/mis-secciones">Mis secciones</Link>
        </nav>
      )}
      {roles.includes("student") && !roles.includes("professor") && (
        <nav>
          <Link to="/mis-cursos">Mis cursos</Link>
        </nav>
      )}
      {(roles.includes("teaching_assistant") || roles.includes("grader")) && (
        <nav>
          <Link to="/secciones-de-apoyo">Secciones de apoyo</Link>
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
