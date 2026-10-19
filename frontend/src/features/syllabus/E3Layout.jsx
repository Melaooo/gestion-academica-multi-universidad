import { useCallback, useEffect, useState } from "react";
import { Navigate, Outlet, useLocation, useMatches, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import AppShell from "../../components/AppShell";
import { getMySections } from "./api";

// Secciones del panel dentro de un curso que todavía no existen (Figma J2): se muestran
// desactivadas para que la navegación se vea completa.
const COURSE_SOON = ["Módulos", "Material", "Tareas", "Notas", "Asistencia", "Personas"];

// Rutas del Admin de Carrera dentro del marco: su revisión, sus cursos y sus secciones.
const PROGRAM_ADMIN_PATHS = ["/coordinacion", "/cursos", "/secciones"];

// Cómo se muestra E3: las rutas del Admin de Carrera, o los cursos del profesor o del alumno.
function roleFor(pathname) {
  return PROGRAM_ADMIN_PATHS.some((path) => pathname.startsWith(path)) ? "program_admin" : "courses";
}

function rail(role) {
  const home = role === "program_admin" ? "/cursos" : "/mis-cursos";
  return [
    { label: "Cuenta", icon: "account", disabled: true },
    // Panel y el resto no son parte de E3: quedan desactivados hasta que alguien los haga.
    { label: "Panel", icon: "panel", disabled: true },
    { label: "Cursos", icon: "courses", to: home, active: true },
    { label: "Calendario", icon: "calendar", disabled: true },
    { label: "Bandeja", icon: "inbox", disabled: true },
    { label: "Ayuda", icon: "help", disabled: true },
  ];
}

function panelFor(role, session, sections, sectionId) {
  if (role === "program_admin") {
    return {
      eyebrow: session.user.program?.name ?? "Carrera",
      title: "Coordinación de Carrera",
      items: [
        { label: "Syllabus por aprobar", to: "/coordinacion/por-aprobar" },
        { label: "Cursos", to: "/cursos" },
        { label: "Secciones", to: "/secciones" },
        { label: "Profesores", disabled: true },
        { label: "Reportes", disabled: true },
      ],
    };
  }
  const section = sections?.find((s) => s.id === Number(sectionId));
  if (sectionId) {
    const base = `/mis-cursos/${sectionId}`;
    return {
      eyebrow: section ? `Curso ${section.period.code}` : "Curso",
      title: section ? `${section.course.code} · ${section.course.name}` : "…",
      items: [
        { label: "Syllabus", to: `${base}/syllabus` },
        { label: "Cronograma", to: `${base}/cronograma` },
        ...COURSE_SOON.map((label) => ({ label, disabled: true })),
      ],
    };
  }
  return {
    eyebrow: sections?.[0] ? `Período ${sections[0].period.code}` : "Período",
    title: "Mis cursos",
    items: [{ label: "Todos los cursos", to: "/mis-cursos", end: true }],
  };
}

// Layout de las pantallas de E3 con el marco del Figma. Las pantallas reciben, además del
// contexto de App, las secciones del profesor o del alumno: `sections` (null mientras carga),
// `sectionsError` y `reloadSections` (para actualizar estados después de enviar o crear).
export default function E3Layout() {
  const context = useOutletContext();
  const { session, setSession } = context;
  const { pathname } = useLocation();
  // El layout no es la ruta más profunda, así que lee los parámetros de la última.
  const { sectionId } = useMatches().at(-1)?.params ?? {};
  const role = roleFor(pathname);
  // El profesor y el alumno tienen secciones que cargar: my-sections/ le responde a cada uno
  // las suyas (al alumno, las secciones donde está inscrito).
  const hasSections =
    role === "courses" &&
    Boolean(session?.authenticated) &&
    ["professor", "student"].some((r) => session.user.roles.includes(r));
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

  async function handleLogout() {
    await apiFetch("/api/accounts/logout/", { method: "POST" });
    setSession({ authenticated: false });
  }

  // App deja pasar este layout antes de tener la sesión.
  if (session === null) return <p className="org-empty">Cargando…</p>;
  if (!session.authenticated) return <Navigate to="/login" replace />;

  return (
    <AppShell rail={rail(role)} panel={panelFor(role, session, sections, sectionId)} onLogout={handleLogout}>
      <Outlet context={{ ...context, sections, sectionsError, reloadSections }} />
    </AppShell>
  );
}
