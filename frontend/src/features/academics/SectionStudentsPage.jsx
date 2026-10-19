import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";

import "./academics.css";

// Alumnos de una sección del Profesor (E2-21): los inscritos vigentes, sin quienes se
// desinscribieron. Si la sección no es suya, la API responde 404 y se avisa que no existe.
export default function SectionStudentsPage() {
  const { sectionId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch(`/api/academics/my-sections/${sectionId}/students/`)
      .then(setData)
      .catch((err) => setError(err.status === 404 ? "La sección no existe." : "No se pudieron cargar los alumnos."));
  }, [sectionId]);

  const section = data?.section;
  const title = section ? `${section.course.code} · sección ${section.number}` : "Alumnos";

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Mis secciones", to: "/mis-secciones" },
          { label: "Alumnos" },
        ]}
        title={title}
      />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {!data && !error && <p className="org-empty">Cargando…</p>}
        {section && (
          <p className="org-empty">
            {section.course.name} · período {section.period.code}
          </p>
        )}
        {data?.students.length === 0 && <p className="org-empty">Esta sección todavía no tiene alumnos inscritos.</p>}
        {data?.students.length > 0 && (
          <table className="org-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Correo</th>
              </tr>
            </thead>
            <tbody>
              {data.students.map(({ id, student }) => (
                <tr key={id}>
                  <td>{student.full_name}</td>
                  <td>{student.email}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
