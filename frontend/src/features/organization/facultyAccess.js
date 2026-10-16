import { isSuperadmin } from "../platform/session";

// Un Admin de Facultad puro no tiene acceso a /facultades ni a /facultades/:id (el
// OrgGuard de esas rutas no lo deja pasar), solo a /mi-facultad. Lo usan las páginas
// de carreras (NewProgramPage, EditProgramPage, ProgramPage) para volver al lugar
// correcto y armar su breadcrumb según quién administra.
export function canSeeFaculty(session) {
  return session.user.roles.includes("university_admin") || isSuperadmin(session);
}

export function facultyPath(session, facultyId) {
  return canSeeFaculty(session) ? `/facultades/${facultyId}` : "/mi-facultad";
}
