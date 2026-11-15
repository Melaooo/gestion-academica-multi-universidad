// Indica si la sesión es de un SuperAdmin. `session` es la respuesta de /api/accounts/session/.
export function isSuperadmin(session) {
  return session.authenticated && session.user.roles.includes("superadmin");
}

// Indica si la sesión es de un usuario institucional, que pertenece a una universidad.
export function isInstitutional(session) {
  return session.authenticated && session.user.university !== null;
}

// Indica si la sesión es de un Directorio (E10): ve varias universidades, no una.
export function isDirectorio(session) {
  return session.authenticated && session.user.roles.includes("directorio");
}

// Nombres de los roles, como los muestra el backend (accounts.models.Role).
export const ROLE_NAMES = {
  superadmin: "SuperAdmin",
  university_admin: "Admin de Universidad",
  faculty_admin: "Admin de Facultad",
  program_admin: "Admin de Carrera",
  professor: "Profesor",
  student: "Alumno",
  teaching_assistant: "Ayudante",
  grader: "Corrector",
  directorio: "Directorio",
};
