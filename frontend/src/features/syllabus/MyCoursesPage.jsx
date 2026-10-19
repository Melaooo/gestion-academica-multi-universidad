import { Link, useOutletContext } from "react-router-dom";

import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import { STATUS } from "./statuses";
import "./syllabus.css";

// Estado de una parte del curso en una tarjeta: texto y color.
function professorStatus(current, open) {
  if (open) return { text: STATUS[open.status]?.label ?? "—", tone: open.status };
  return current ? { text: "Aprobado", tone: "approved" } : { text: "Pendiente", tone: "pending" };
}

// Mis cursos (Figma J2 · 01): una tarjeta por sección del profesor con el estado de su
// cronograma (E3-04 y E3-10).
export default function MyCoursesPage() {
  const { sections, sectionsError } = useOutletContext();

  return (
    <section className="org-page">
      <OrgTopbar breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Cursos" }]} title="Mis cursos" />
      <div className="org-content">
        {sectionsError && <p className="org-error">{sectionsError}</p>}
        {sections === null && !sectionsError && <p className="org-empty">Cargando…</p>}
        {sections?.length === 0 && <p className="org-empty">No tienes secciones asignadas.</p>}
        {sections?.length > 0 && (
          <div className="syl-cards">
            {sections.map((section) => {
              const schedule = professorStatus(section.current_structure, section.open_structure);
              const ready = schedule.tone === "approved";
              return (
                <Link key={section.id} className={`syl-card${ready ? " is-ready" : ""}`} to={`/mis-cursos/${section.id}/cronograma`}>
                  <span className={`org-badge ${ready ? "syl-badge-approved" : "syl-badge-draft"}`}>
                    {ready ? "Activo" : "Por completar"}
                  </span>
                  <span className="syl-card-title">
                    {section.course.code} · {section.course.name}
                  </span>
                  <span className="syl-card-meta">
                    Sección {section.number} · {section.period.code}
                  </span>
                  <span className="syl-card-states">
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
