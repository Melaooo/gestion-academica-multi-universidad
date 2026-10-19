import { apiFetch } from "../../api/client";

// Endpoints de E3 (contrato-e3.md). Las pantallas llaman a estas funciones y no a las rutas,
// así que si la API cambia una ruta, se corrige solo aquí.
const BASE = "/api/syllabus";

// ---------- Estructura de la sección: profesor ----------

// Secciones del profesor, con su versión vigente y su propuesta abierta (o null).
export function getMySections() {
  return apiFetch(`${BASE}/my-sections/`);
}

// Abre una propuesta en borrador, que parte como copia de la vigente si existe.
export function openStructure(sectionId) {
  return apiFetch(`${BASE}/sections/${sectionId}/structures/`, { method: "POST" });
}

export function getStructure(id) {
  return apiFetch(`${BASE}/structures/${id}/`);
}

// Guarda todas las unidades y todo el cronograma; lo que no se manda se borra.
export function saveStructure(id, content) {
  return apiFetch(`${BASE}/structures/${id}/`, { method: "PUT", body: content });
}

export function submitStructure(id) {
  return apiFetch(`${BASE}/structures/${id}/submit/`, { method: "POST" });
}

export function getCurrentStructure(sectionId) {
  return apiFetch(`${BASE}/sections/${sectionId}/current-structure/`);
}

// ---------- Estructura de la sección: Admin de Carrera ----------

// Las propuestas de su carrera en revisión, aprobadas, rechazadas o reemplazadas (nunca los
// borradores), de la más antigua a la más nueva según su envío: { id, section, status,
// submitted_at, submitted_by }. Sin filtro, para contar cuántas hay en cada estado.
export function getReviewableStructures() {
  return apiFetch(`${BASE}/structures/`);
}

// El mismo detalle que ve el profesor: la API también se lo muestra al Admin de Carrera.
export const getStructureForReview = getStructure;

export function approveStructure(id) {
  return apiFetch(`${BASE}/structures/${id}/approve/`, { method: "POST" });
}

export function rejectStructure(id, reason) {
  return apiFetch(`${BASE}/structures/${id}/reject/`, { method: "POST", body: { reason } });
}
