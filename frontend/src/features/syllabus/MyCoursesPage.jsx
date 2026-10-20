import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, EmptyState, ErrorBlock, LoadingRows, Notice, PageActions, StatusChip } from "../../components/ui";
import { getMyCourses } from "./api";
import { STATUS } from "./statuses";
import "./syllabus.css";

// Estado de una parte del curso en una tarjeta, para el profesor: `key` (pending, approved o el
// estado de la propuesta abierta), el texto y el tono con que se colorea.
function professorStatus(current, open) {
  if (open) return { key: open.status, text: STATUS[open.status]?.label ?? "—", tone: STATUS[open.status]?.tone ?? "neutral" };
  return current ? { key: "approved", text: "Aprobado", tone: "success" } : { key: "pending", text: "Pendiente", tone: "warning" };
}

// Para el alumno solo importa si ya hay una versión vigente: nunca ve propuestas (E3-13).
function studentStatus(current) {
  return current ? { key: "approved", text: "Disponible", tone: "success" } : { key: "pending", text: "Pendiente", tone: "warning" };
}

// Chip de la tarjeta (Figma: «Nuevo» / «Activo»). Activo: syllabus y cronograma aprobados.
// Nuevo: el profesor todavía no propone el syllabus. Si no, queda por completar.
function cardState(isProfessor, syllabus, schedule) {
  if (syllabus?.key === "approved" && schedule.key === "approved") return { label: "Activo", tone: "success", modifier: "active" };
  if (!isProfessor) return { label: "En preparación", tone: "neutral" };
  if (syllabus?.key === "pending") return { label: "Nuevo", tone: "info", modifier: "new" };
  return { label: "Por completar", tone: "neutral" };
}

// Mis cursos (Figma J2 · 01): una tarjeta por sección con el estado de su syllabus (del curso)
// y de su cronograma (de la sección). Al profesor le avisa los cursos que todavía necesitan que
// proponga el syllabus (E3-04 y E3-10); el alumno ve si ya están disponibles (E3-13).
export default function MyCoursesPage() {
  const { session, sections, sectionsError, reloadSections } = useOutletContext();
  const isProfessor = session.user.roles.includes("professor");
  const statusOf = (current, open) => (isProfessor ? professorStatus(current, open) : studentStatus(current));
  // Estado del syllabus por id de curso, de una sola llamada a my-courses/ (null mientras carga).
  const [syllabi, setSyllabi] = useState(null);
  const [syllabiError, setSyllabiError] = useState(false);

  usePageTitle("Mis cursos", [{ label: "Inicio", to: "/inicio" }, { label: "Mis cursos" }]);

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

  // Secciones cuyo curso todavía no tiene syllabus propuesto (Figma: «Tienes un curso nuevo asignado»),
  // una por curso: el syllabus es del curso, lo comparten sus secciones.
  const pending = isProfessor
    ? (sections ?? []).filter(
        (s, index, all) =>
          syllabi?.[s.course.id]?.key === "pending" && all.findIndex((o) => o.course.id === s.course.id) === index,
      )
    : [];
  // Acción principal del profesor: proponer el syllabus que falta o, si no falta ninguno, seguir
  // con el primer cronograma que todavía no está aprobado ni en revisión.
  const scheduleTodo = (sections ?? []).find((s) => {
    const key = professorStatus(s.current_structure, s.open_structure).key;
    return ["pending", "draft", "rejected"].includes(key);
  });

  return (
    <div className="sga-page">
      {isProfessor && pending.length > 0 && (
        <Notice
          tone="info"
          title={pending.length === 1 ? "Tienes un curso nuevo asignado" : `Tienes ${pending.length} cursos nuevos asignados`}
        >
          {pending.map((s) => `${s.course.code} · ${s.course.name}`).join(", ")} requiere
          {pending.length === 1 ? "" : "n"} que propongas el syllabus.
        </Notice>
      )}
      {syllabiError && (
        <Notice tone="warning">No se pudo cargar el estado del syllabus de tus cursos.</Notice>
      )}

      {sectionsError ? (
        <ErrorBlock message={sectionsError} onRetry={reloadSections} />
      ) : sections === null ? (
        <LoadingRows rows={2} columns={2} />
      ) : sections.length === 0 ? (
        <EmptyState>{isProfessor ? "No tienes secciones asignadas." : "No estás inscrito en ningún curso."}</EmptyState>
      ) : (
        <div className="sga-syllabus-grid">
          {sections.map((section) => {
            const syllabus = syllabi?.[section.course.id];
            const schedule = statusOf(section.current_structure, section.open_structure);
            const state = cardState(isProfessor, syllabus, schedule);
            return (
              <Link
                key={section.id}
                className={`sga-syllabus-course${state.modifier ? ` sga-syllabus-course--${state.modifier}` : ""}`}
                to={`/mis-cursos/${section.id}/syllabus`}
              >
                <StatusChip tone={state.tone}>{state.label}</StatusChip>
                <span className="sga-syllabus-course__title">
                  {section.course.code} · {section.course.name}
                </span>
                <span className="sga-syllabus-course__meta">
                  Sección {section.number} · {section.period.code}
                </span>
                <span className="sga-syllabus-course__states">
                  <span className={`sga-syllabus-tone--${syllabus?.tone ?? "neutral"}`}>Syllabus: {syllabus?.text ?? "—"}</span>
                  <span className={`sga-syllabus-tone--${schedule.tone}`}>Cronograma: {schedule.text}</span>
                </span>
              </Link>
            );
          })}
        </div>
      )}

      {isProfessor && (pending.length > 0 || scheduleTodo) && (
        <PageActions>
          {pending.length > 0 ? (
            <Button size="lg" to={`/mis-cursos/${pending[0].id}/syllabus`}>
              Añadir syllabus
            </Button>
          ) : (
            <Button size="lg" to={`/mis-cursos/${scheduleTodo.id}/cronograma`}>
              Ir al cronograma
            </Button>
          )}
        </PageActions>
      )}
    </div>
  );
}
