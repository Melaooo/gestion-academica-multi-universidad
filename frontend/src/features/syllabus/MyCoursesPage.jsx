import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";

import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import { getMyCourses } from "./api";
import { STATUS } from "./statuses";
import "./syllabus.css";

// Estado de una parte del curso en una tarjeta, para el profesor: texto y color.
function professorStatus(current, open) {
  if (open) return { text: STATUS[open.status]?.label ?? "—", tone: open.status };
  return current ? { text: "Aprobado", tone: "approved" } : { text: "Pendiente", tone: "pending" };
}

// Para el alumno solo importa si ya hay una versión vigente: nunca ve propuestas (E3-13).
function studentStatus(current) {
  return current ? { text: "Disponible", tone: "approved" } : { text: "Pendiente", tone: "pending" };
}

// Mis cursos (Figma J2 · 01): una tarjeta por sección con el estado de su syllabus (del curso)
// y de su cronograma (de la sección). Al profesor le avisa los cursos que todavía necesitan que
// proponga el syllabus (E3-04 y E3-10); el alumno ve si ya están disponibles (E3-13).
export default function MyCoursesPage() {
  const { session, sections, sectionsError } = useOutletContext();
  const isProfessor = session.user.roles.includes("professor");
  const statusOf = (current, open) => (isProfessor ? professorStatus(current, open) : studentStatus(current));
  // Estado del syllabus por id de curso, de una sola llamada a my-courses/ (null mientras carga).
  const [syllabi, setSyllabi] = useState(null);
  const [syllabiError, setSyllabiError] = useState(false);

  useEffect(() => {
    let active = true;
    getMyCourses()
      .then((courses) => {
        if (active) {
          setSyllabi(Object.fromEntries(courses.map((c) => [c.id, statusOf(c.current_syllabus, c.open_syllabus)])));
        }
      })
      // Sin este aviso, "Syllabus: —" se confundiría con un curso que no tiene syllabus.
      .catch(() => active && setSyllabiError(true));
    return () => {
      active = false;
    };
    // statusOf solo cambia con el rol.
  }, [isProfessor]);

  // Cursos donde el profesor todavía no propone el syllabus (Figma: "Tienes un curso nuevo asignado").
  const pendingCodes = isProfessor
    ? [...new Set((sections ?? []).filter((s) => syllabi?.[s.course.id]?.tone === "pending").map((s) => s.course.code))]
    : [];

  return (
    <section className="org-page">
      <OrgTopbar breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Cursos" }]} title="Mis cursos" />
      <div className="org-content">
        {sectionsError && <p className="org-error">{sectionsError}</p>}
        {syllabiError && <p className="org-error">No se pudo cargar el estado del syllabus de tus cursos.</p>}
        {sections === null && !sectionsError && <p className="org-empty">Cargando…</p>}
        {sections?.length === 0 && (
          <p className="org-empty">{isProfessor ? "No tienes secciones asignadas." : "No estás inscrito en ningún curso."}</p>
        )}
        {pendingCodes.length > 0 && (
          <div className="syl-banner">
            <strong>
              {pendingCodes.length === 1 ? "Tienes un curso sin syllabus" : `Tienes ${pendingCodes.length} cursos sin syllabus`}
            </strong>
            {pendingCodes.join(", ")} requiere{pendingCodes.length === 1 ? "" : "n"} que propongas el syllabus.
          </div>
        )}
        {sections?.length > 0 && (
          <div className="syl-cards">
            {sections.map((section) => {
              const syllabus = syllabi?.[section.course.id];
              const schedule = statusOf(section.current_structure, section.open_structure);
              const ready = syllabus?.tone === "approved" && schedule.tone === "approved";
              return (
                <Link key={section.id} className={`syl-card${ready ? " is-ready" : ""}`} to={`/mis-cursos/${section.id}/syllabus`}>
                  <span className={`org-badge ${ready ? "syl-badge-approved" : "syl-badge-draft"}`}>
                    {ready ? "Activo" : isProfessor ? "Por completar" : "En preparación"}
                  </span>
                  <span className="syl-card-title">
                    {section.course.code} · {section.course.name}
                  </span>
                  <span className="syl-card-meta">
                    Sección {section.number} · {section.period.code}
                  </span>
                  <span className="syl-card-states">
                    <span className={`syl-tone-${syllabus?.tone ?? "pending"}`}>Syllabus: {syllabus?.text ?? "—"}</span>
                    <span className={`syl-tone-${schedule.tone}`}>Cronograma: {schedule.text}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
