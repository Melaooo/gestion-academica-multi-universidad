import { useEffect, useState } from "react";
import { Link, useLocation, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import "../organization/organization.css";
import OrgTopbar from "../organization/OrgTopbar";

import "./academics.css";
import SectionsTable from "./SectionsTable";

const MONTHS = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

// Período como en el mockup: "2026-20 · Agosto – Diciembre 2026". Las fechas de la API
// (AAAA-MM-DD) se leen por partes, sin pasar nada por Date, para no correrlas por la zona horaria.
function formatPeriod({ code, start_date, end_date }) {
  const [startYear, startMonth] = start_date.split("-");
  const [endYear, endMonth] = end_date.split("-");
  const start = MONTHS[Number(startMonth) - 1];
  const end = `${MONTHS[Number(endMonth) - 1]} ${endYear}`;
  const range = startYear === endYear ? `${start} – ${end}` : `${start} ${startYear} – ${end}`;
  return `${code} · ${range}`;
}

// Aviso posterior a crear el curso: cuántas secciones se crearon y en qué período (E2-11).
function sectionsSummary(sections) {
  if (sections.length === 0) {
    return "El curso no tiene secciones.";
  }
  const created = sections.length === 1 ? "Se creó 1 sección" : `Se crearon ${sections.length} secciones`;
  return `${created} en el período ${sections[0].academic_period.code}.`;
}

// Detalle de un curso (E2-05), como la pantalla "05 Curso creado y asignado" del
// mockup (J1). Si se llega recién creado (nota `created` en la navegación), muestra
// el aviso de éxito y el botón para crear otro; si se vuelve de editarlo (nota `edited`,
// E2-07), el aviso de que se editó. El botón "Editar" solo aparece si el curso está activo.
// Las tarjetas y el período muestran la sección 1, que es a la que se llega después de
// crear un curso con sus secciones (E2-11).
export default function CourseDetailPage() {
  const { id } = useParams();
  const courseUrl = `/api/academics/courses/${id}/`;
  const [course, setCourse] = useState(null);
  const [error, setError] = useState(null);
  const location = useLocation();
  const { session } = useOutletContext();
  // El traspaso es del Admin de Carrera: la API responde 403 al SuperAdmin, que sí puede ver el curso.
  const canTransfer = session.user.roles.includes("program_admin");
  const justCreated = location.state?.created;
  const justEdited = location.state?.edited;
  const firstSection = course?.sections.find((section) => section.number === 1);
  // Activo si el curso y su sección 1 lo están; un curso sin secciones depende solo de sí mismo.
  const isActive = course?.is_active && (!firstSection || firstSection.is_active);

  useEffect(() => {
    apiFetch(courseUrl)
      .then(setCourse)
      .catch((err) => setError(err.status === 404 ? "El curso no existe." : "No se pudo cargar el curso."));
  }, [courseUrl]);

  // Después de traspasar una sección, solo cambia su profesor: lo demás del curso sigue igual.
  function handleTransferred(sectionId, professor) {
    setCourse((current) => ({
      ...current,
      sections: current.sections.map((s) => (s.id === sectionId ? { ...s, professor } : s)),
    }));
  }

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
            <p className="academics-success-text">{sectionsSummary(course.sections)}</p>
          </div>
        )}
        {course && justEdited && (
          <div className="academics-success" role="status">
            <h3 className="academics-success-title">Curso editado.</h3>
          </div>
        )}
        {course && (
          <>
            {/* TODO: los "—" que quedan son datos que todavía no existen: el material, los
                inscritos (se muestran siempre 0: aún no se cuentan las inscripciones del curso)
                y "Creado por", que no se guarda en ningún modelo. El profesor asignado es el
                de la sección 1. */}
            <div className="academics-cards">
              <div className="academics-card">
                <p className="academics-card-label">Sigla</p>
                <p className="academics-card-value">{course.code}</p>
                <p className="academics-card-hint">{firstSection ? `Sección ${firstSection.number}` : "Sin secciones"}</p>
              </div>
              <div className="academics-card">
                <p className="academics-card-label">Cupos</p>
                <p className="academics-card-value">{firstSection?.capacity ?? "—"}</p>
                <p className="academics-card-hint">{firstSection ? "0 inscritos" : "—"}</p>
              </div>
              <div className="academics-card">
                <p className="academics-card-label">Material</p>
                <p className="academics-card-value">—</p>
                <p className="academics-card-hint">archivos traspasados</p>
              </div>
              <div className="academics-card">
                <p className="academics-card-label">Estado</p>
                <p className={`academics-card-value ${isActive ? "academics-card-value-active" : "academics-card-value-inactive"}`}>
                  {isActive ? "Activo" : "Desactivado"}
                </p>
                <p className="academics-card-hint">{firstSection?.academic_period.code ?? "—"}</p>
              </div>
            </div>
            <div className="academics-section-header">
              <h3 className="org-section-title">Resumen del curso</h3>
              {course.is_active && (
                <Link className="org-btn-small" to={`/cursos/${id}/editar`}>
                  Editar
                </Link>
              )}
            </div>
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
                  <td>{firstSection?.professor?.full_name ?? "—"}</td>
                </tr>
                <tr>
                  <td>Período</td>
                  <td>{firstSection ? formatPeriod(firstSection.academic_period) : "—"}</td>
                </tr>
                <tr>
                  <td>Creado por</td>
                  <td>—</td>
                </tr>
              </tbody>
            </table>
            {course.sections.length > 0 && (
              <>
                <h3 className="org-section-title">Secciones</h3>
                <SectionsTable
                  sections={course.sections}
                  canTransfer={canTransfer}
                  onTransferred={handleTransferred}
                />
              </>
            )}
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
