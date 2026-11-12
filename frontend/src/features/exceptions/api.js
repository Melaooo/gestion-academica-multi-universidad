import { apiFetch } from "../../api/client";

// Endpoints de las excepciones (E7). Las pantallas llaman a estas funciones y no a las rutas, así
// que si la API cambia una ruta, se corrige solo aquí.
const BASE = "/api/exceptions";

// Las notas oficiales de una sección del profesor, para elegir la que necesita una excepción
// (E7-06): { section: { id, number, is_active, record_closed, course: { code, name }, period:
// { code } }, scale: { min, max }, grades: [{ id, value, evaluation: { id, name }, enrollment,
// student: { id, email, full_name }, pending_request }] }. `record_closed` dice si el acta está
// cerrada, que es cuando se pide la excepción. `pending_request` es null o la solicitud pendiente de
// esa nota: { id, proposed_value }. No vienen los alumnos que ya no están inscritos.
export function getSectionGrades(sectionId) {
  return apiFetch(`${BASE}/my-sections/${sectionId}/grades/`);
}

// Las solicitudes de excepción de una sección del profesor (E7-07), de la más reciente a la más
// antigua, cada una como la responde requestException. `status` es pending, approved, rejected o
// applied; una resuelta trae `reviewed_at` y quién la resolvió en `reviewed_by`, salvo una aplicada,
// que se aplicó sola al reabrirse el acta y lo trae en null. Una rechazada trae su
// `rejection_reason`. No vienen los alumnos que ya no están inscritos.
export function getSectionRequests(sectionId) {
  return apiFetch(`${BASE}/my-sections/${sectionId}/requests/`);
}

// Pide una excepción (E7-06) con { grade, proposed_value, justification }. Responde la solicitud,
// pendiente: { id, grade: { id, evaluation, enrollment, student }, previous_value, proposed_value,
// justification, status, rejection_reason, requested_by, requested_at, reviewed_by, reviewed_at }.
export function requestException(sectionId, body) {
  return apiFetch(`${BASE}/my-sections/${sectionId}/requests/`, { method: "POST", body });
}
