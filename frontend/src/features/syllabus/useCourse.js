import { useOutletContext, useParams } from "react-router-dom";

// Lo que comparten las pantallas de un curso dentro de E3Layout: la sección de la URL entre
// las del usuario, si es profesor (si no, es alumno) y cómo recargar las secciones.
export function useCourse() {
  const context = useOutletContext();
  const { sectionId } = useParams();
  const { session, sections, sectionsError, reloadSections } = context;
  const section = sections?.find((s) => s.id === Number(sectionId)) ?? null;
  return {
    session,
    sections,
    sectionsError,
    reloadSections,
    section,
    // null mientras cargan las secciones; false si la sección no es del usuario.
    found: sections === null ? null : section !== null,
    isProfessor: session.user.roles.includes("professor"),
  };
}
