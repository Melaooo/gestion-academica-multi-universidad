import { useCallback, useEffect, useState } from "react";
import { Navigate, Outlet, useMatches, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import AppShell from "../../components/AppShell";
import { getMySections } from "./api";

// Secciones del panel dentro de un curso que todavía no existen (Figma J2): se muestran
// desactivadas para que la navegación se vea completa.
const COURSE_SOON = ["Módulos", "Material", "Tareas", "Notas", "Asistencia", "Personas"];

function rail() {
  return [
    { label: "Cuenta", icon: "account", disabled: true },
    // Panel y el resto no son parte de E3: quedan desactivados hasta que alguien los haga.
    { label: "Panel", icon: "panel", disabled: true },
    { label: "Cursos", icon: "courses", to: "/mis-cursos", active: true },
    { label: "Calendario", icon: "calendar", disabled: true },
    { label: "Bandeja", icon: "inbox", disabled: true },
    { label: "Ayuda", icon: "help", disabled: true },
  ];
}

function panelFor(sections, sectionId) {
  const section = sections?.find((s) => s.id === Number(sectionId));
  if (sectionId) {
    const base = `/mis-cursos/${sectionId}`;
    return {
      eyebrow: section ? `Curso ${section.period.code}` : "Curso",
      title: section ? `${section.course.code} · ${section.course.name}` : "…",
      items: [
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
// contexto de App, las secciones del profesor: `sections` (null mientras carga),
// `sectionsError` y `reloadSections` (para actualizar estados después de enviar o crear).
export default function E3Layout() {
  const context = useOutletContext();
  const { session, setSession } = context;
  // El layout no es la ruta más profunda, así que lee los parámetros de la última.
  const { sectionId } = useMatches().at(-1)?.params ?? {};
  const isProfessor = Boolean(session?.authenticated && session.user.roles.includes("professor"));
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
    if (isProfessor) reloadSections();
  }, [isProfessor, reloadSections]);

  async function handleLogout() {
    await apiFetch("/api/accounts/logout/", { method: "POST" });
    setSession({ authenticated: false });
  }

  // App deja pasar este layout antes de tener la sesión.
  if (session === null) return <p className="org-empty">Cargando…</p>;
  if (!session.authenticated) return <Navigate to="/login" replace />;

  return (
    <AppShell rail={rail()} panel={panelFor(sections, sectionId)} onLogout={handleLogout}>
      <Outlet context={{ ...context, sections, sectionsError, reloadSections }} />
    </AppShell>
  );
}
