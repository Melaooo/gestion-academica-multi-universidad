import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";

import "./academics.css";

const MY_SECTIONS_URL = "/api/academics/my-sections/";

// Mis secciones (E2-20): las secciones que el Profesor tiene asignadas, cada una con su
// período, carrera y universidad, y los accesos a su gestión académica. Las desactivadas
// van atenuadas, porque siguen siendo suyas pero ya no admiten cambios.
export default function MySectionsPage() {
  const [sections, setSections] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch(MY_SECTIONS_URL)
      .then(setSections)
      .catch(() => setError("No se pudieron cargar tus secciones."));
  }, []);

  return (
    <section className="org-page">
      <OrgTopbar breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Mis secciones" }]} title="Mis secciones" />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {sections === null && !error && <p className="org-empty">Cargando…</p>}
        {sections?.length === 0 && <p className="org-empty">No tienes secciones asignadas.</p>}
        {sections?.length > 0 && (
          <table className="org-table">
            <thead>
              <tr>
                <th>Curso</th>
                <th>Sección</th>
                <th>Período</th>
                <th>Carrera</th>
                <th>Universidad</th>
                <th>Alumnos</th>
                <th>Estado</th>
                <th>Gestión</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((section) => (
                <tr key={section.id} className={section.is_active ? undefined : "academics-row-inactive"}>
                  <td>
                    {section.course.code} · {section.course.name}
                  </td>
                  <td>{section.number}</td>
                  <td>{section.period.code}</td>
                  <td>{section.program.name}</td>
                  <td>{section.university.name}</td>
                  <td>{section.student_count}</td>
                  <td>
                    <span className={`org-badge ${section.is_active ? "org-badge-active" : "org-badge-inactive"}`}>
                      {section.is_active ? "Activa" : "Desactivada"}
                    </span>
                  </td>
                  <td>
                    <Link className="org-link" to={`/mis-cursos/${section.id}/cronograma`}>
                      Cronograma
                    </Link>{" "}
                    ·{" "}
                    <Link className="org-link" to={`/mis-secciones/${section.id}/alumnos`}>
                      Alumnos
                    </Link>{" "}
                    ·{" "}
                    <Link className="org-link" to={`/mis-secciones/${section.id}/apoyo`}>
                      Apoyo
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
