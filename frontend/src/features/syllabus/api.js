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

// ---------- Syllabus del curso (un PDF o un texto redactado): profesor ----------

// Los cursos del profesor, con su versión vigente y su propuesta abierta de syllabus:
// { id, code, name, is_active, current_syllabus: {id, reviewed_at} | null, open_syllabus: {id, status} | null }.
export function getMyCourses() {
  return apiFetch(`${BASE}/my-courses/`);
}

export function getSyllabus(id) {
  return apiFetch(`${BASE}/syllabi/${id}/`);
}

export function getCurrentSyllabus(courseId) {
  return apiFetch(`${BASE}/courses/${courseId}/current-syllabus/`);
}

// La versión vigente y la propuesta abierta del syllabus de `courseId`, completas: { current, open }.
export async function getSyllabusState(courseId) {
  const summary = (await getMyCourses()).find((c) => c.id === courseId);
  const [current, open] = await Promise.all([
    summary?.current_syllabus ? getCurrentSyllabus(courseId) : null,
    summary?.open_syllabus ? getSyllabus(summary.open_syllabus.id) : null,
  ]);
  return { current, open };
}

// Abre una propuesta en borrador. Si el curso tiene versión vigente, parte con una copia de su PDF o
// de su texto redactado.
export function openSyllabus(courseId) {
  return apiFetch(`${BASE}/courses/${courseId}/syllabi/`, { method: "POST" });
}

// Guarda el motivo del cambio y, si viene, un PDF nuevo o el texto redactado en Markdown
// (multipart). Sin `file` ni `content`, el contenido queda igual. Un syllabus es un PDF o un
// texto: el PDF borra el texto, y un texto con contenido quita el PDF (E3-14).
export function saveSyllabus(id, { file, content, changeReason = "" }) {
  const form = new FormData();
  form.append("change_reason", changeReason);
  if (file) form.append("file", file);
  else if (content !== undefined) form.append("content", content);
  return apiFetch(`${BASE}/syllabi/${id}/`, { method: "PUT", body: form });
}

export function submitSyllabus(id) {
  return apiFetch(`${BASE}/syllabi/${id}/submit/`, { method: "POST" });
}

// El enlace para abrir el PDF: `file.url` es una ruta de la API, con el mismo prefijo que las llamadas.
export function syllabusFileUrl(file) {
  return `${import.meta.env.VITE_API_URL ?? ""}${file.url}`;
}

// ---------- Syllabus del curso: Admin de Carrera ----------

// Los syllabus de su carrera, menos los borradores: { id, course, status, submitted_at, submitted_by }.
// Sin filtro, para contar cuántos hay en cada estado. El PDF o el texto y el motivo del cambio están
// en el detalle.
export function getReviewableSyllabi() {
  return apiFetch(`${BASE}/syllabi/`);
}

// El mismo detalle que ve el profesor, con `file` o `content` y `change_reason`.
export const getSyllabusForReview = getSyllabus;

export function approveSyllabus(id) {
  return apiFetch(`${BASE}/syllabi/${id}/approve/`, { method: "POST" });
}

export function rejectSyllabus(id, reason) {
  return apiFetch(`${BASE}/syllabi/${id}/reject/`, { method: "POST", body: { reason } });
}
