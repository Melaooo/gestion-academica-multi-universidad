import { ROLE_NAMES, isDirectorio, isInstitutional, isSuperadmin } from "../features/platform/session";

// Navegación del marco (rail y panel) a partir de la sesión y la ruta actual. Un solo lugar:
// las features no arman su propia navegación; si una pantalla necesita un panel propio
// (por ejemplo, el curso dentro de /mis-cursos/:id) lo declara con usePanel().

const PROGRAM_ADMIN_PATHS = ["/coordinacion", "/cursos", "/secciones", "/mi-carrera"];
const PROFESSOR_PATHS = ["/mis-cursos", "/mis-secciones"];
const SUPPORT_PATHS = ["/secciones-de-apoyo"];
const UNIVERSITY_PATHS = ["/mi-universidad", "/facultades", "/usuarios", "/periodos", "/reportes/rendimiento", "/reportes/carreras"];
const FACULTY_PATHS = ["/mi-facultad", "/actas", "/excepciones", "/auditoria", "/reportes/notas"];

function startsWithAny(pathname, paths) {
  return paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

// Rol con el que se muestra la pantalla actual. Una persona puede tener varios roles; la ruta decide.
export function roleFor(session, pathname) {
  if (!session?.authenticated) return null;
  const roles = session.user.roles;
  if (isSuperadmin(session) && pathname.startsWith("/superadmin")) return "superadmin";
  // El Directorio también cambia su contraseña en /mi-cuenta (E1-29), con su propio panel.
  if (isDirectorio(session) && startsWithAny(pathname, ["/directorio", "/mi-cuenta"])) return "directorio";
  if (startsWithAny(pathname, PROGRAM_ADMIN_PATHS) && roles.includes("program_admin")) return "program_admin";
  if (startsWithAny(pathname, PROFESSOR_PATHS) && roles.includes("professor")) return "professor";
  if (startsWithAny(pathname, ["/mis-cursos", "/mis-notas", "/mi-historial", "/mis-anuncios"]) && roles.includes("student")) return "student";
  if (startsWithAny(pathname, SUPPORT_PATHS)) return roles.includes("teaching_assistant") ? "teaching_assistant" : "grader";
  if (startsWithAny(pathname, FACULTY_PATHS) && roles.includes("faculty_admin")) return "faculty_admin";
  if (startsWithAny(pathname, UNIVERSITY_PATHS) && roles.includes("university_admin")) return "university_admin";
  if (startsWithAny(pathname, ["/facultades"]) && isSuperadmin(session)) return "superadmin";
  // Inicio y rutas sin rol propio: el primer rol que tenga la persona, en orden de alcance.
  for (const role of ["superadmin", "university_admin", "faculty_admin", "program_admin", "professor", "teaching_assistant", "grader", "student"]) {
    if (roles.includes(role)) return role;
  }
  return null;
}

// Inicio de cada rol: la pantalla con la que empieza su trabajo.
export function homeFor(role) {
  return {
    superadmin: "/superadmin",
    university_admin: "/inicio",
    faculty_admin: "/inicio",
    program_admin: "/inicio",
    professor: "/inicio",
    teaching_assistant: "/inicio",
    grader: "/inicio",
    directorio: "/directorio",
  }[role] ?? "/inicio";
}

// Rail: Cuenta, Panel, Cursos, Calendario, Bandeja, Ayuda (Figma). Lo que no existe queda
// deshabilitado para que la navegación se vea completa.
export function railFor(session, pathname) {
  const role = roleFor(session, pathname);
  const admin = ["superadmin", "university_admin", "faculty_admin", "program_admin"].includes(role);
  const home = { superadmin: "/superadmin", directorio: "/directorio" }[role] ?? "/inicio";
  const courses = {
    superadmin: null,
    university_admin: "/periodos",
    faculty_admin: null,
    program_admin: "/cursos",
    professor: "/mis-cursos",
    teaching_assistant: "/secciones-de-apoyo",
    grader: "/secciones-de-apoyo",
    student: "/mis-cursos",
  }[role];
  const coursesActive = startsWithAny(pathname, [...PROGRAM_ADMIN_PATHS.filter((p) => p !== "/mi-carrera"), ...PROFESSOR_PATHS, ...SUPPORT_PATHS, "/periodos", "/mis-anuncios"]);
  // Cuenta: cambiar la contraseña propia (E1-29), para todos menos el SuperAdmin: los usuarios
  // institucionales y el Directorio, que no tiene universidad.
  const accountActive = startsWithAny(pathname, ["/mi-cuenta"]);

  return [
    session && (isInstitutional(session) || isDirectorio(session))
      ? { label: "Cuenta", icon: "account", to: "/mi-cuenta/contrasena", active: accountActive }
      : { label: "Cuenta", icon: "account", disabled: true },
    { label: "Panel", icon: "panel", to: home, active: pathname === home || (admin && !coursesActive && !accountActive) },
    courses ? { label: "Cursos", icon: "courses", to: courses, active: coursesActive } : { label: "Cursos", icon: "courses", disabled: true },
    { label: "Calendario", icon: "calendar", disabled: true },
    { label: "Bandeja", icon: "inbox", disabled: true },
    { label: "Ayuda", icon: "help", disabled: true },
  ];
}

// Panel: eyebrow + título del contexto + ítems. `extras` lo pasa usePanel() para un contexto
// más específico (un curso, una facultad).
export function panelFor(session, pathname) {
  const role = roleFor(session, pathname);
  if (!role) return null;
  const { user } = session;
  const universityName = user.university?.name ?? "Universidad";

  switch (role) {
    case "superadmin":
      return {
        eyebrow: "Plataforma",
        title: "Administración",
        items: [
          { label: "Panel", to: "/superadmin", end: true },
          { label: "Universidades", to: "/superadmin/universidades" },
          { label: "Directorio", to: "/superadmin/directorio" },
          { label: "Facultades", to: "/facultades" },
          { label: "Rendimiento por facultad", to: "/reportes/rendimiento" },
          { label: "Rendimiento por carrera", to: "/reportes/carreras" },
        ],
      };
    case "university_admin":
      return {
        eyebrow: "Universidad",
        title: universityName,
        items: [
          { label: "Panel de universidad", to: "/inicio", end: true },
          { label: "Mi universidad", to: "/mi-universidad" },
          { label: "Facultades", to: "/facultades" },
          { label: "Usuarios", to: "/usuarios" },
          { label: "Períodos", to: "/periodos" },
          { label: "Rendimiento por facultad", to: "/reportes/rendimiento" },
          { label: "Rendimiento por carrera", to: "/reportes/carreras" },
          { label: "Configuración", disabled: true },
        ],
      };
    case "faculty_admin":
      return {
        eyebrow: "Facultad",
        title: user.faculty?.name ?? "Facultad",
        items: [
          { label: "Panel de facultad", to: "/inicio", end: true },
          { label: "Mi facultad", to: "/mi-facultad" },
          { label: "Profesores", disabled: true },
          { label: "Actas", to: "/actas" },
          { label: "Excepciones", to: "/excepciones" },
          { label: "Auditoría", to: "/auditoria" },
          { label: "Reportes", to: "/reportes/notas" },
          { label: "Configuración", disabled: true },
        ],
      };
    case "program_admin":
      return {
        eyebrow: user.program?.name ?? "Carrera",
        title: "Coordinación de Carrera",
        items: [
          { label: "Panel", to: "/inicio", end: true },
          { label: "Mi carrera", to: "/mi-carrera" },
          { label: "Syllabus por aprobar", to: "/coordinacion/por-aprobar" },
          { label: "Cursos", to: "/cursos" },
          { label: "Secciones", to: "/secciones" },
          { label: "Profesores", disabled: true },
          { label: "Reportes", disabled: true },
          { label: "Configuración", disabled: true },
        ],
      };
    case "professor":
      return {
        eyebrow: "Profesor",
        title: "Mis cursos",
        items: [
          { label: "Panel", to: "/inicio", end: true },
          { label: "Todos los cursos", to: "/mis-cursos", end: true },
          { label: "Mis secciones", to: "/mis-secciones" },
          { label: "Activos", disabled: true },
          { label: "Por iniciar", disabled: true },
          { label: "Cerrados", disabled: true },
          { label: "Favoritos", disabled: true },
        ],
      };
    case "student":
      return {
        eyebrow: "Alumno",
        title: "Mis cursos",
        items: [
          { label: "Panel", to: "/inicio", end: true },
          { label: "Todos los cursos", to: "/mis-cursos", end: true },
          { label: "Anuncios", to: "/mis-anuncios" },
          { label: "Notas", to: "/mis-notas" },
          { label: "Historial académico", to: "/mi-historial" },
        ],
      };
    case "directorio":
      return {
        eyebrow: "Directorio",
        title: "Reportes",
        items: [
          { label: "Resumen", to: "/directorio", end: true },
          { label: "Desempeño docente", to: "/directorio/profesores" },
        ],
      };
    case "teaching_assistant":
    case "grader": {
      // Notas (E6-08) son de una sección: dentro de una lleva a las suyas, y fuera, a la lista,
      // donde cada sección tiene su botón "Notas". En las notas, solo queda marcado Notas, y en la
      // lista, solo Secciones de apoyo, aunque los dos lleven ahí.
      const sectionId = pathname.match(/^\/secciones-de-apoyo\/(\d+)(\/|$)/)?.[1];
      const grades = sectionId ? `/secciones-de-apoyo/${sectionId}/notas` : "/secciones-de-apoyo";
      return {
        eyebrow: ROLE_NAMES[role],
        title: "Mis secciones",
        items: [
          { label: "Panel", to: "/inicio", end: true },
          { label: "Secciones de apoyo", to: "/secciones-de-apoyo", end: pathname === grades },
          sectionId ? { label: "Notas", to: grades, end: true } : { label: "Notas", to: grades, active: false },
          { label: "Asistencia", disabled: true },
        ],
      };
    }
    default:
      return {
        eyebrow: ROLE_NAMES[role] ?? "Cuenta",
        title: universityName,
        items: [{ label: "Panel", to: "/inicio", end: true }],
      };
  }
}
