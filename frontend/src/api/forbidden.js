// Avisos de cada 403 de la API. App los usa para comprobar si la sesión venció (Entrega 3,
// sección 4.2), porque la API responde 403 tanto sin sesión como sin permiso. Está aparte de
// client.js para que las pruebas que reemplazan ese módulo no se queden sin este registro.
const listeners = new Set();

// Registra `listener`, que recibe la ruta que respondió 403. Devuelve la función que lo quita.
export function onForbidden(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// apiFetch la llama con cada 403.
export function notifyForbidden(path) {
  listeners.forEach((listener) => listener(path));
}
