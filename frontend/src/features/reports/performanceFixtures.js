// Datos de ejemplo de la API del reporte de rendimiento del Admin de Universidad (E10-05), para las
// pruebas de las pantallas de esta feature. No es un archivo de pruebas: lo importan los *.test.jsx.
import { emptySummaryOf, indicator, summaryOf } from "./gradeReportFixtures";

export const PERIODS_URL = "/api/reports/university/periods/";
export const FACULTIES_URL = "/api/reports/university/faculties/performance/";

// Los períodos de la universidad (la forma de `university_periods`): 2026-20 es el de por defecto.
export const PERIODS = [
  { id: 12, code: "2026-20", is_active: true, is_default: true },
  { id: 11, code: "2025-10", is_active: true, is_default: false },
];

// Las universidades entre las que elige el SuperAdmin (la forma de `institutions.views.universities`).
export const UNIVERSITIES_URL = "/api/institutions/universities/";
export const UNIVERSITIES = [
  { id: 1, name: "Universidad de Prueba", domain: "prueba.cl", is_active: true, uses_support_roles: false },
  { id: 2, name: "Universidad del Norte", domain: "norte.cl", is_active: true, uses_support_roles: false },
];

// Las sesiones con que se abren los reportes: el Admin de Universidad ve la suya; el SuperAdmin la elige.
export const UNIVERSITY_ADMIN_SESSION = {
  authenticated: true,
  user: { email: "rector@prueba.cl", roles: ["university_admin"] },
};
export const SUPERADMIN_SESSION = {
  authenticated: true,
  user: { email: "superadmin@example.com", roles: ["superadmin"], university: null },
};

// El `summary` de una fila: el de notas de `group_summary` más el porcentaje de asistencia.
export function performanceSummary({ attendance = "80.0", ...grades } = {}) {
  return { ...summaryOf(grades), attendance_rate: indicator(attendance) };
}

// Una fila sin notas ni asistencia: cada indicador sin valor y con su razón.
export function emptyPerformanceSummary({ total = 0 } = {}) {
  return { ...emptySummaryOf("no_grades", { total }), attendance_rate: indicator(null, "no_attendance") };
}

// La respuesta de `faculty_performance` con tres facultades: una con notas altas, una con notas bajas
// y una sin datos.
export const FACULTIES_BODY = {
  university: { id: 1, name: "Universidad de Prueba" },
  period: { id: 12, code: "2026-20" },
  faculties: [
    { faculty: { id: 3, name: "Facultad de Derecho" }, summary: emptyPerformanceSummary() },
    {
      faculty: { id: 1, name: "Facultad de Ingeniería" },
      summary: performanceSummary({
        average: "5.0",
        passingRate: "100.0",
        min: "4.0",
        max: "6.0",
        progress: "100.0",
        attendance: "50.0",
        total: 2,
        withAverage: 2,
      }),
    },
    {
      faculty: { id: 2, name: "Facultad de Medicina" },
      summary: performanceSummary({
        average: "3.0",
        passingRate: "0.0",
        min: "3.0",
        max: "3.0",
        progress: "100.0",
        attendance: "66.7",
        total: 1,
        withAverage: 1,
      }),
    },
  ],
};

// La respuesta de `faculty_course_performance` con dos cursos de Ingeniería.
export const COURSES_BODY = {
  university: { id: 1, name: "Universidad de Prueba" },
  period: { id: 11, code: "2025-10" },
  faculty: { id: 1, name: "Facultad de Ingeniería" },
  courses: [
    {
      course: { id: 7, code: "ICC1001", name: "Programación", program: { id: 3, name: "Ingeniería Civil" } },
      summary: performanceSummary({ average: "4.5", attendance: "90.0", total: 3, withAverage: 3 }),
    },
    {
      course: { id: 8, code: "ICC4204", name: "Ingeniería de Software", program: { id: 3, name: "Ingeniería Civil" } },
      summary: emptyPerformanceSummary({ total: 2 }),
    },
  ],
};

export const PROGRAMS_URL = "/api/reports/university/programs/performance/";

// La respuesta de `program_performance` con tres carreras: dos de Ingeniería, con notas altas y bajas,
// y una sin datos.
export const PROGRAMS_BODY = {
  university: { id: 1, name: "Universidad de Prueba" },
  period: { id: 12, code: "2026-20" },
  programs: [
    {
      program: { id: 3, name: "Ingeniería Civil", faculty: { id: 1, name: "Facultad de Ingeniería" } },
      summary: performanceSummary({
        average: "5.0",
        passingRate: "100.0",
        min: "4.0",
        max: "6.0",
        progress: "100.0",
        attendance: "50",
        total: 2,
        withAverage: 2,
      }),
    },
    {
      program: { id: 4, name: "Ingeniería Industrial", faculty: { id: 1, name: "Facultad de Ingeniería" } },
      summary: performanceSummary({
        average: "2.0",
        passingRate: "0.0",
        min: "2.0",
        max: "2.0",
        progress: "100.0",
        attendance: "100",
        total: 1,
        withAverage: 1,
      }),
    },
    {
      program: { id: 5, name: "Derecho", faculty: { id: 3, name: "Facultad de Derecho" } },
      summary: emptyPerformanceSummary(),
    },
  ],
};

// La respuesta de `program_course_performance` con los mismos dos cursos de `COURSES_BODY`, que son
// de Ingeniería Civil.
export const PROGRAM_COURSES_BODY = {
  university: { id: 1, name: "Universidad de Prueba" },
  period: { id: 11, code: "2025-10" },
  program: { id: 3, name: "Ingeniería Civil", faculty: { id: 1, name: "Facultad de Ingeniería" } },
  courses: COURSES_BODY.courses,
};
