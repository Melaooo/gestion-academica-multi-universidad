// Indica si la sesión es de un SuperAdmin. `session` es la respuesta de /api/accounts/session/.
export function isSuperadmin(session) {
  return session.authenticated && session.user.roles.includes("superadmin");
}
