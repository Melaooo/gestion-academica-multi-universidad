export const fieldMessage = (value) => Array.isArray(value) ? value.join(" ") : value;

export function adminError(error, fallback = "No se pudo completar la operación. Comprueba tu conexión e intenta nuevamente.") {
  if (error.code === "SESSION_CHECK_NETWORK_ERROR") return "No pudimos comprobar tu sesión por un problema de conexión. Revisa tu conexión e inténtalo nuevamente.";
  if (error.status === 403 && /^CSRF\s+Failed:/i.test(String(error.data?.detail ?? ""))) return "No pudimos validar la solicitud. Recarga la página e intenta nuevamente.";
  if (error.data?.detail) return fieldMessage(error.data.detail);
  if (error.status === 403) return "No tienes permiso para realizar esta operación. Comprueba tu sesión y vuelve a intentarlo.";
  if (error.status === 404) return "No se encontró la universidad o la cuenta solicitada. Actualiza la página.";
  return fallback;
}
