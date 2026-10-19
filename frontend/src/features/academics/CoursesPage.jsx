import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";

import "./academics.css";

const COURSES_URL = "/api/academics/courses/";

// Cursos (E2-06), adaptado de la pantalla "01 Directorio de profesores" del mockup (J1).
// El SuperAdmin ve los de todas las universidades, así que además ve la carrera, la
// facultad y la universidad de cada uno; el Admin de Carrera ve solo los de su carrera.
// Los desactivados van aparte, al final, para no confundirlos con la oferta vigente.
// Si se llega después de eliminar un curso (nota `deleted`, E2-08), muestra el aviso.
export default function CoursesPage() {
  const { session } = useOutletContext();
  const justDeleted = useLocation().state?.deleted;
  const isSuperadmin = session.user.roles.includes("superadmin");
  const program = session.user.program;
  const [courses, setCourses] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    apiFetch(COURSES_URL)
      .then(setCourses)
      .catch(() => setError("No se pudieron cargar los cursos."));
  }, []);

  // La búsqueda compara la sigla y el nombre; el orden por sigla ya viene de la API.
  const visible = useMemo(() => {
    if (!courses) return courses;
    const q = query.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter((c) => c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
  }, [courses, query]);

  const active = visible?.filter((c) => c.is_active) ?? [];
  const inactive = visible?.filter((c) => !c.is_active) ?? [];
  // Las tarjetas cuentan sobre todos los cursos, no sobre los que deja la búsqueda.
  const inactiveCount = courses ? courses.filter((c) => !c.is_active).length : 0;

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Cursos" }]}
        title={!isSuperadmin && program ? `Cursos · ${program.name}` : "Cursos"}
      />
      <div className="org-content">
        {justDeleted && (
          <div className="academics-success" role="status">
            <h3 className="academics-success-title">Curso eliminado.</h3>
          </div>
        )}
        {courses && (
          <div className="org-stats">
            <div className="org-stat">
              <p className="org-stat-label">CURSOS</p>
              <p className="org-stat-value">{courses.length - inactiveCount}</p>
              <p className="org-stat-caption">activos</p>
            </div>
            <div className="org-stat">
              <p className="org-stat-label">DESACTIVADOS</p>
              <p className="org-stat-value">{inactiveCount}</p>
              <p className="org-stat-caption">fuera de la oferta</p>
            </div>
          </div>
        )}
        <div className="org-toolbar">
          <input
            className="org-search"
            type="search"
            placeholder="Buscar por sigla o nombre…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Link className="org-btn-create" to="/cursos/nuevo">
            Crear curso
          </Link>
        </div>
        {error && <p className="org-error">{error}</p>}
        {visible === null && !error && <p className="org-empty">Cargando…</p>}
        {visible?.length === 0 && (
          <p className="org-empty">
            {courses.length === 0 ? "No hay cursos registrados." : "Ningún curso coincide con la búsqueda."}
          </p>
        )}
        {visible?.length > 0 && active.length === 0 && <p className="org-empty">No hay cursos activos que mostrar.</p>}
        {active.length > 0 && <CoursesTable courses={active} isSuperadmin={isSuperadmin} />}
        {inactive.length > 0 && (
          <>
            <h3 className="org-section-title">Desactivados</h3>
            <CoursesTable courses={inactive} isSuperadmin={isSuperadmin} />
          </>
        )}
      </div>
    </section>
  );
}

// Una tabla de cursos; las filas de los desactivados van atenuadas.
// TODO (E2-14): "—" en Secciones hasta que se puedan consultar las secciones de cada curso.
function CoursesTable({ courses, isSuperadmin }) {
  return (
    <table className="org-table">
      <thead>
        <tr>
          <th>Sigla</th>
          <th>Nombre</th>
          {isSuperadmin && (
            <>
              <th>Carrera</th>
              <th>Facultad</th>
              <th>Universidad</th>
            </>
          )}
          <th>Secciones</th>
          <th>Estado</th>
        </tr>
      </thead>
      <tbody>
        {courses.map((course) => (
          <tr key={course.id} className={course.is_active ? undefined : "academics-row-inactive"}>
            <td>
              <Link className="org-link" to={`/cursos/${course.id}`}>
                {course.code}
              </Link>
            </td>
            <td>{course.name}</td>
            {isSuperadmin && (
              <>
                <td>{course.program.name}</td>
                <td>{course.faculty.name}</td>
                <td>{course.university.name}</td>
              </>
            )}
            <td>—</td>
            <td>
              <span className={`org-badge ${course.is_active ? "org-badge-active" : "org-badge-inactive"}`}>
                {course.is_active ? "Activo" : "Desactivado"}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
