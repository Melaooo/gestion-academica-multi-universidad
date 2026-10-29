import { render } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";

import AppShell from "../../components/AppShell";
import AttendancePage from "./AttendancePage";
import AttendanceSummaryPage from "./AttendanceSummaryPage";
import ClassAttendancePage from "./ClassAttendancePage";
import NewClassPage from "./NewClassPage";

export const SECTION = {
  id: 7,
  number: 2,
  course: { id: 2, code: "ICC4204", name: "Introducción a la Ingeniería de Software" },
  period: { id: 3, code: "2026-20", start_date: "2026-08-03", end_date: "2026-12-11" },
};

export const PROFESSOR = { id: 9, email: "profesor@prueba.cl", full_name: "Ana Rojas" };

export const ANA = { enrollment: 11, student: { id: 21, email: "ana@prueba.cl", full_name: "Ana Pérez" } };
export const BETO = { enrollment: 12, student: { id: 22, email: "beto@prueba.cl", full_name: "Beto Soto" } };

// Lo que responde GET sections/<id>/ al profesor: la sección, si recibe clases y por qué no, sus
// alumnos y sus clases.
export function sectionState(fields) {
  return {
    section: SECTION,
    viewer: "staff",
    can_record: true,
    record_blocker: null,
    students: [ANA, BETO],
    classes: [],
    ...fields,
  };
}

// Lo que responde GET sections/<id>/ a un alumno inscrito: solo sus marcas, sus totales y su
// porcentaje.
export function studentState(fields) {
  return {
    section: SECTION,
    viewer: "student",
    classes: [
      { id: 6, date: "2026-10-22", status: "excused", corrected_at: "2026-10-27T23:30:00-03:00" },
      { id: 5, date: "2026-10-20", status: "present", corrected_at: null },
      { id: 4, date: "2026-10-15", status: null, corrected_at: null },
    ],
    counts: { present: 1, absent: 0, excused: 1, missing: 1 },
    percentage: 50,
    ...fields,
  };
}

// Una sección que no recibe clases, con el motivo que da la API.
export function blockedState(recordBlocker, fields) {
  return sectionState({ can_record: false, record_blocker: recordBlocker, ...fields });
}

// Lo que responde GET classes/<id>/ (y el POST al registrar y el PUT al corregir).
export function classState(fields) {
  return {
    section: SECTION,
    can_record: true,
    record_blocker: null,
    class_session: { id: 5, date: "2026-10-20", recorded_by: PROFESSOR, created_at: "2026-10-20T11:05:00-03:00" },
    students: [
      { ...ANA, status: "present" },
      { ...BETO, status: "absent" },
    ],
    ...fields,
  };
}

// Lo que responde GET sections/<id>/summary/: la situación acumulada de cada alumno.
export function summaryState(fields) {
  return {
    section: SECTION,
    classes: 4,
    students: [
      { ...ANA, counts: { present: 3, absent: 0, excused: 1, missing: 0 }, percentage: 75 },
      { ...BETO, counts: { present: 2, absent: 1, excused: 0, missing: 1 }, percentage: 67 },
    ],
    ...fields,
  };
}

export function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

// Las pantallas de asistencia en sus rutas, con la sesión del profesor que les da App. `path` puede
// ser un objeto con `state`, como lo deja navigate(). Con `shell` van dentro del marco real, para
// probar el breadcrumb. Devuelve el router, para revisar a dónde navegó.
export function renderAt(path, { shell = false } = {}) {
  const session = { authenticated: true, user: { email: "profesor@prueba.cl", roles: ["professor"] } };
  const outlet = <Outlet context={{ session }} />;
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: shell ? <AppShell session={session}>{outlet}</AppShell> : outlet,
        children: [
          { path: "/mis-cursos/:sectionId/asistencia", element: <AttendancePage /> },
          { path: "/mis-cursos/:sectionId/asistencia/nueva", element: <NewClassPage /> },
          { path: "/mis-cursos/:sectionId/asistencia/resumen", element: <AttendanceSummaryPage /> },
          { path: "/mis-cursos/:sectionId/asistencia/:classId", element: <ClassAttendancePage /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}
