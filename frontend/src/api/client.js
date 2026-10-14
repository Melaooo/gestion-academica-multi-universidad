// Vacía cuando frontend y API comparten origen (proxy de Vite en desarrollo).
// Si en producción la API queda en otro dominio, se define VITE_API_URL.
const API_URL = import.meta.env.VITE_API_URL ?? "";

function getCookie(name) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

// Envía la cookie de sesión en cada solicitud y, en las que modifican datos,
// el token CSRF que exige Django.
export async function apiFetch(path, { method = "GET", body } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (method !== "GET") {
    headers["X-CSRFToken"] = getCookie("csrftoken") ?? "";
  }

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    credentials: "include",
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`${method} ${path} respondió ${response.status}`);
  }
  return response.status === 204 ? null : response.json();
}
