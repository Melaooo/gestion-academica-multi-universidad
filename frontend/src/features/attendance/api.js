import { apiFetch } from "../../api/client";

// Endpoints de la asistencia (E5). Las pantallas llaman a estas funciones y no a las rutas, así
// que si la API cambia una ruta, se corrige solo aquí.
const BASE = "/api/attendance";

// La asistencia de la sección. `viewer` dice cómo entra quien pide, y con eso lo que trae:
// - "staff", el profesor (E5-02): { section: { id, number, course, period: { code, start_date,
//   end_date } }, viewer, can_record, record_blocker, students: [{ enrollment, student }], classes:
//   [{ id, date, recorded_by, created_at, counts: { present, absent, excused, missing } }] }.
//   `record_blocker` es null o por qué no recibe clases: algo desactivado o un período que todavía
//   no empieza. `missing` son los inscritos hoy sin marca en esa clase, porque se inscribieron
//   después.
// - "student", un alumno inscrito (E5-05 y E5-06), solo lo suyo: { section, viewer, classes: [{ id,
//   date, status, corrected_at }], counts: { present, absent, excused, missing }, percentage }.
//   `status` es null en las clases anteriores a su inscripción, `corrected_at` es cuándo el profesor
//   corrigió su marca por última vez (o null) y `percentage` es un entero, o null sin marcas.
// Las clases van de la más reciente a la más antigua.
export function getSectionAttendance(sectionId) {
  return apiFetch(`${BASE}/sections/${sectionId}/`);
}

// Registra una clase (E5-01) con { date: "AAAA-MM-DD", records: [{ enrollment, status }] }, una
// marca por alumno inscrito. Responde lo mismo que getClass.
export function recordClass(sectionId, body) {
  return apiFetch(`${BASE}/sections/${sectionId}/`, { method: "POST", body });
}

// Una clase con la marca de cada alumno inscrito hoy (E5-02): { section, can_record,
// record_blocker, class_session: { id, date, recorded_by, created_at }, students: [{ enrollment,
// student, status }] }. `status` es null si el alumno se inscribió después de la clase.
// `can_record` y `record_blocker` dicen si la sección admite corregirla, como en la lista.
export function getClass(classId) {
  return apiFetch(`${BASE}/classes/${classId}/`);
}

// Corrige marcas de una clase (E5-03) con { records: [{ enrollment, status }] }: solo las que
// cambian, y también las de quien no tenía marca. Las demás quedan como estaban. Responde lo mismo
// que getClass.
export function correctClass(classId, body) {
  return apiFetch(`${BASE}/classes/${classId}/`, { method: "PUT", body });
}

// La asistencia consolidada de la sección (E5-04): { section, classes, students: [{ enrollment,
// student, counts: { present, absent, excused, missing }, percentage }] }. `classes` es cuántas
// clases hay registradas. `percentage` es un entero, o null si el alumno no tiene marcas.
export function getSectionSummary(sectionId) {
  return apiFetch(`${BASE}/sections/${sectionId}/summary/`);
}
