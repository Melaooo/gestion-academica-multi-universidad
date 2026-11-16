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

// Las solicitudes pendientes de las secciones de la facultad del Admin de Facultad (E7-08), de la
// más antigua a la más nueva. Cada una viene como las de getSectionRequests, con su sección y si el
// alumno sigue inscrito: { ..., section: { id, number, is_active, record_closed, course: { code,
// name }, period: { code } }, enrollment_active }. No vienen las resueltas ni las de otras
// facultades. La de un alumno que ya no está inscrito sí viene, con `enrollment_active` en false,
// para que se pueda resolver.
export function getFacultyRequests() {
  return apiFetch(`${BASE}/my-faculty/requests/`);
}

// Aprueba una solicitud pendiente de la facultad (E7-09): la nota oficial toma el valor propuesto.
// No lleva body. Responde la solicitud, ya aprobada, como las de getFacultyRequests. Una solicitud
// ya resuelta o de una sección desactivada responde 409, y la nota no cambia.
export function approveFacultyRequest(requestId) {
  return apiFetch(`${BASE}/my-faculty/requests/${requestId}/approve/`, { method: "POST" });
}

// Rechaza una solicitud pendiente de la facultad (E7-10) con { reason }, el motivo que el profesor
// ve en su sección. Responde la solicitud, ya rechazada, como las de getFacultyRequests. La nota
// oficial no cambia. Una solicitud ya resuelta o de una sección desactivada responde 409.
export function rejectFacultyRequest(requestId, reason) {
  return apiFetch(`${BASE}/my-faculty/requests/${requestId}/reject/`, { method: "POST", body: { reason } });
}
