import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import "../organization/organization.css";
import OrgTopbar from "../organization/OrgTopbar";

import "./academics.css";

// Detalle de un curso (E2-05), como la pantalla "05 Curso creado y asignado" del
// mockup (J1). Si se llega recién creado (nota `created` en la navegación), muestra
// el aviso de éxito y el botón para crear otro.
export default function CourseDetailPage() {
  const { id } = useParams();
  const courseUrl = `/api/academics/courses/${id}/`;
  const [course, setCourse] = useState(null);
  const [error, setError] = useState(null);
  const location = useLocation();
  const justCreated = location.state?.created;

  useEffect(() => {
    apiFetch(courseUrl)
      .then(setCourse)
      .catch((err) => setError(err.status === 404 ? "El curso no existe." : "No se pudo cargar el curso."));
  }, [courseUrl]);

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Cursos", to: "/cursos" },
          { label: course ? course.code : "…" },
        ]}
        title={course ? `${course.code} · ${course.name}` : "Curso"}
      />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {course && justCreated && (
          <div className="academics-success">
            <h3 className="academics-success-title">Curso creado correctamente</h3>
            <p className="academics-success-text">Ya puedes usarlo para crear sus secciones.</p>
          </div>
        )}
        {course && (
          <>
            {/* TODO (E2-11): los "—" son datos que el curso no tiene. Número de sección, cupos,
                material, período y profesor salen de las secciones, y "Creado por" no se guarda
                en ningún modelo. La carrera y la facultad sí vienen del curso. */}
            <div className="academics-cards">
              <div className="academics-card">
                <p className="academics-card-label">Sigla</p>
                <p className="academics-card-value">{course.code}</p>
                <p className="academics-card-hint">—</p>
              </div>
              <div className="academics-card">
                <p className="academics-card-label">Cupos</p>
                <p className="academics-card-value">—</p>
                <p className="academics-card-hint">—</p>
              </div>
              <div className="academics-card">
                <p className="academics-card-label">Material</p>
                <p className="academics-card-value">—</p>
                <p className="academics-card-hint">archivos traspasados</p>
              </div>
              <div className="academics-card">
                <p className="academics-card-label">Estado</p>
                <p className={`academics-card-value ${course.is_active ? "academics-card-value-active" : "academics-card-value-inactive"}`}>
                  {course.is_active ? "Activo" : "Desactivado"}
                </p>
                <p className="academics-card-hint">—</p>
              </div>
            </div>
            <h3 className="org-section-title">
              Resumen del curso
            </h3>
            <table className="org-table academics-summary">
              <thead>
                <tr>
                  <th>Campo</th>
                  <th>Valor</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Nombre</td>
                  <td>{course.name}</td>
                </tr>
                <tr>
                  <td>Carrera</td>
                  <td>{course.program.name}</td>
                </tr>
                <tr>
                  <td>Facultad</td>
                  <td>{course.faculty.name}</td>
                </tr>
                <tr>
                  <td>Profesor asignado</td>
                  <td>—</td>
                </tr>
                <tr>
                  <td>Período</td>
                  <td>—</td>
                </tr>
                <tr>
                  <td>Creado por</td>
                  <td>—</td>
                </tr>
              </tbody>
            </table>
            {justCreated && (
              <div className="org-actions">
                <Link className="org-btn-secondary" to="/cursos/nuevo">
                  Crear otro curso
                </Link>
              </div>
            )}
          </>
        )}
        {!course && !error && <p className="org-empty">Cargando…</p>}
      </div>
    </section>
  );
}
