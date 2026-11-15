import { apiFetch } from "../../api/client";

// Endpoints del material del curso (E4). Las pantallas llaman a estas funciones y no a las rutas,
// así que si la API cambia una ruta, se corrige solo aquí.
const BASE = "/api/materials";

// La sección, cómo entra quien pide, si puede subir y cambiar material en ella, y su material, del
// más nuevo al más antiguo: { section: { id, number, course, period }, viewer, can_upload,
// materials: [{ id, name, content_type, size, uploaded_by, created_at, replaced_by, replaced_at,
// url }] }. `viewer` es "staff" (profesor o ayudante) o "student" (alumno inscrito, E4-05), y al
// alumno no le llegan `uploaded_by` ni `replaced_by`. `replaced_by` y `replaced_at` son null si el
// archivo nunca se reemplazó (E4-03).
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

// Reemplaza el archivo de un material (E4-03). La API responde el material, con el nombre del
// archivo nuevo (numerado si ya estaba en la sección) y quién lo reemplazó y cuándo.
export function replaceMaterial(id, file) {
  const form = new FormData();
  form.append("file", file);
  return apiFetch(`${BASE}/${id}/`, { method: "PUT", body: form });
}

// Elimina un material (E4-04). La API responde 204.
export function deleteMaterial(id) {
  return apiFetch(`${BASE}/${id}/`, { method: "DELETE" });
}

// El enlace para abrir o descargar el archivo: `material.url` es una ruta de la API, con el
// mismo prefijo que las llamadas.
export function materialFileUrl(material) {
  return `${import.meta.env.VITE_API_URL ?? ""}${material.url}`;
}
