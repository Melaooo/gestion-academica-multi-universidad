import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";
import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import { ROLE_NAMES } from "../platform/session";

import "./academics.css";

// Secciones de apoyo (E2-18): las secciones donde un profesor asignó al Ayudante o Corrector,
// con su rol en cada una. Es el acceso de ese usuario a la sección dentro de su rol.
export default function MySupportSectionsPage() {
  const [sections, setSections] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch("/api/academics/my-support-sections/")
      .then(setSections)
      .catch(() => setError("No se pudieron cargar tus secciones de apoyo."));
  }, []);

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Secciones de apoyo" }]}
        title="Secciones de apoyo"
      />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {sections === null && !error && <p className="org-empty">Cargando…</p>}
        {sections?.length === 0 && <p className="org-empty">Todavía no te asignan a ninguna sección.</p>}
        {sections?.length > 0 && (
          <table className="org-table">
            <thead>
              <tr>
                <th>Curso</th>
                <th>Sección</th>
                <th>Período</th>
                <th>Carrera</th>
                <th>Profesor</th>
                <th>Rol</th>
                <th>Estado</th>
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
                  <td>{section.professor ? section.professor.full_name : "—"}</td>
                  <td>{section.roles.map((role) => ROLE_NAMES[role]).join(", ")}</td>
                  <td>
                    <span className={`org-badge ${section.is_active ? "org-badge-active" : "org-badge-inactive"}`}>
                      {section.is_active ? "Activa" : "Desactivada"}
                    </span>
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
