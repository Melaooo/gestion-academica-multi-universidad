import { apiFetch } from "../../api/client";

// Endpoints de la asistencia (E5). Las pantallas llaman a estas funciones y no a las rutas, así
// que si la API cambia una ruta, se corrige solo aquí.
const BASE = "/api/attendance";

// La sección, si recibe clases nuevas, sus alumnos inscritos y sus clases, de la más reciente a la
// más antigua: { section: { id, number, course, period: { code, start_date, end_date } },
// can_record, record_blocker, students: [{ enrollment, student }], classes: [{ id, date,
// recorded_by, created_at, counts: { present, absent, excused, missing } }] }. `record_blocker` es
// null o por qué no recibe clases: algo desactivado o un período que todavía no empieza.
// `missing` son los inscritos hoy sin marca en esa clase, porque se inscribieron después.
export function getSectionAttendance(sectionId) {
  return apiFetch(`${BASE}/sections/${sectionId}/`);
}

// Registra una clase (E5-01) con { date: "AAAA-MM-DD", records: [{ enrollment, status }] }, una
// marca por alumno inscrito. Responde lo mismo que getClass.
export function recordClass(sectionId, body) {
  return apiFetch(`${BASE}/sections/${sectionId}/`, { method: "POST", body });
}

// Una clase con la marca de cada alumno inscrito hoy (E5-02): { section, class_session: { id,
// date, recorded_by, created_at }, students: [{ enrollment, student, status }] }. `status` es null
// si el alumno se inscribió después de la clase.
export function getClass(classId) {
  return apiFetch(`${BASE}/classes/${classId}/`);
}
