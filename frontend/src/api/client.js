import { notifyForbidden } from "./forbidden";

// Vacía cuando frontend y API comparten origen (proxy de Vite en desarrollo).
// Si en producción la API queda en otro dominio, se define VITE_API_URL.
const API_URL = import.meta.env.VITE_API_URL ?? "";

function getCookie(name) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

// Envía la cookie de sesión en cada solicitud y, en las que modifican datos,
// el token CSRF que exige Django. Un `body` FormData (por ejemplo, para subir un archivo) va
// tal cual, en multipart/form-data: su Content-Type lo pone el navegador, con el separador.
export async function apiFetch(path, { method = "GET", body } = {}) {
  const headers = {};
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) {
    headers["Content-Type"] = "application/json";
  }
  if (method !== "GET") {
    headers["X-CSRFToken"] = getCookie("csrftoken") ?? "";
  }

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    credentials: "include",
    body: body === undefined || isForm ? body : JSON.stringify(body),
  });

  if (!response.ok) {
    // El error lleva el código y el cuerpo de la respuesta, para mostrar el detail de la API.
    const error = new Error(`${method} ${path} respondió ${response.status}`);
    error.status = response.status;
    error.data = await response.json().catch(() => null);
    // Sin sesión o sin permiso: App comprueba cuál de los dos (forbidden.js).
    if (response.status === 403) notifyForbidden(path);
    throw error;
  }
  return response.status === 204 ? null : response.json();
}
