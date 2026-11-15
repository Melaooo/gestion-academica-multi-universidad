import OrgGuard from "../organization/OrgGuard";
import E3Layout from "../syllabus/E3Layout";
import AttendancePage from "./AttendancePage";
import AttendanceSummaryPage from "./AttendanceSummaryPage";
import ClassAttendancePage from "./ClassAttendancePage";
import NewClassPage from "./NewClassPage";

// Rutas de la asistencia (E5). Se agregan al router en src/router.jsx. Van dentro del panel del
// curso (E3Layout), junto al syllabus, el cronograma y el material.
// - Profesor y alumno: la asistencia de la sección. La misma pantalla muestra a cada uno lo suyo,
//   según lo que diga la API: al profesor, las clases (E5-02); al alumno, sus marcas y su
//   porcentaje (E5-05 y E5-06).
// - Solo el profesor: registrar una clase (E5-01), consultar cada una y corregir sus marcas (E5-02 y
//   E5-03) y el resumen por alumno (E5-04). «resumen» y «nueva» ganan sobre «:classId».
// La API responde 403 a cualquier otro rol y 404 al SuperAdmin, que no tiene secciones propias.
export const attendanceRoutes = [
  {
    element: <E3Layout />,
    children: [
      {
        element: <OrgGuard roles={["professor", "student"]} allowSuperadmin={false} />,
        children: [{ path: "mis-cursos/:sectionId/asistencia", element: <AttendancePage /> }],
      },
      {
        element: <OrgGuard roles={["professor"]} allowSuperadmin={false} />,
        children: [
          { path: "mis-cursos/:sectionId/asistencia/nueva", element: <NewClassPage /> },
          { path: "mis-cursos/:sectionId/asistencia/resumen", element: <AttendanceSummaryPage /> },
          { path: "mis-cursos/:sectionId/asistencia/:classId", element: <ClassAttendancePage /> },
        ],
      },
    ],
  },
];
