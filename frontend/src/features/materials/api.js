import { apiFetch } from "../../api/client";

// Endpoints del material del curso (E4). Las pantallas llaman a estas funciones y no a las rutas,
// así que si la API cambia una ruta, se corrige solo aquí.
const BASE = "/api/materials";

// La sección, si recibe material nuevo y su material, del más nuevo al más antiguo:
// { section: { id, number, course, period }, can_upload,
//   materials: [{ id, name, content_type, size, uploaded_by, created_at, url }] }.
export function getSectionMaterials(sectionId) {
  return apiFetch(`${BASE}/sections/${sectionId}/`);
}

// Sube un archivo. La API responde el material con el nombre con que quedó: si el nombre ya
// estaba en la sección, con un número (guia-1.pdf).
export function uploadMaterial(sectionId, file) {
  const form = new FormData();
  form.append("file", file);
  return apiFetch(`${BASE}/sections/${sectionId}/`, { method: "POST", body: form });
}

// El enlace para abrir o descargar el archivo: `material.url` es una ruta de la API, con el
// mismo prefijo que las llamadas.
export function materialFileUrl(material) {
  return `${import.meta.env.VITE_API_URL ?? ""}${material.url}`;
}
