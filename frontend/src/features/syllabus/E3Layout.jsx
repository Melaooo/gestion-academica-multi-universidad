import { useCallback, useEffect, useState } from "react";
import { Navigate, Outlet, useMatches, useOutletContext } from "react-router-dom";

import { usePanel } from "../../components/AppShell";
import { getMySections } from "./api";

// Secciones del panel dentro de un curso que todavía no existen (Figma J2): se muestran
// desactivadas para que la navegación se vea completa.
const COURSE_SOON = ["Módulos", "Tareas", "Notas", "Personas", "Configuración"];

// Layout de las pantallas del profesor y del alumno (E3) y del admin de carrera dentro del marco.
// Carga las secciones una vez y, dentro de un curso, reemplaza el panel del marco por
// el del curso. Las pantallas reciben, además del contexto de App: `sections` (null mientras
// carga), `sectionsError` y `reloadSections` (para actualizar estados después de enviar o crear).
export default function E3Layout() {
  const context = useOutletContext();
  const { session } = context;
  // El layout no es la ruta más profunda, así que lee los parámetros de la última.
  const { sectionId } = useMatches().at(-1)?.params ?? {};
  // El profesor y el alumno tienen secciones que cargar: my-sections/ le responde a cada uno
  // las suyas (al alumno, las secciones donde está inscrito).
  const hasSections = Boolean(session?.authenticated) && ["professor", "student"].some((r) => session.user.roles.includes(r));
  const [sections, setSections] = useState(null);
  const [sectionsError, setSectionsError] = useState(null);

  const reloadSections = useCallback(
    () =>
      getMySections()
        .then((data) => {
          setSections(data);
          setSectionsError(null);
        })
        .catch((err) => setSectionsError(err.data?.detail ?? "No se pudieron cargar tus cursos.")),
    [],
  );

  useEffect(() => {
    if (hasSections) reloadSections();
  }, [hasSections, reloadSections]);

  const section = sectionId ? sections?.find((s) => s.id === Number(sectionId)) : null;
  usePanel(
    sectionId
      ? {
          eyebrow: section ? `Curso ${section.period.code}` : "Curso",
          title: section ? `${section.course.code} · ${section.course.name}` : "…",
          items: [
            { label: "Inicio", to: "/mis-cursos", end: true },
            { label: "Syllabus", to: `/mis-cursos/${sectionId}/syllabus` },
            { label: "Cronograma", to: `/mis-cursos/${sectionId}/cronograma` },
            // Material (E4) es de la feature materials, para el profesor y el alumno.
            { label: "Material", to: `/mis-cursos/${sectionId}/material` },
            // Asistencia (E5) es de la feature attendance: el profesor ve las clases de la sección
            // (E5-01 a E5-04) y el alumno, sus marcas y su porcentaje (E5-05 y E5-06).
            { label: "Asistencia", to: `/mis-cursos/${sectionId}/asistencia` },
            // Anuncios (E8) es de la feature announcements: el profesor publica y consulta los de la
            // sección (E8-01 y E8-02) y el alumno inscrito los lee.
            { label: "Anuncios", to: `/mis-cursos/${sectionId}/anuncios` },
            ...COURSE_SOON.map((label) => ({ label, disabled: true })),
          ],
        }
      : null,
  );

  // App deja pasar este layout antes de tener la sesión.
  if (session === null) return null;
  if (!session.authenticated) return <Navigate to="/login" replace />;

  return <Outlet context={{ ...context, sections, sectionsError, reloadSections }} />;
}
