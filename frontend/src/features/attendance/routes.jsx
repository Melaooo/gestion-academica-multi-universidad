import OrgGuard from "../organization/OrgGuard";
import E3Layout from "../syllabus/E3Layout";
import AttendancePage from "./AttendancePage";
import ClassAttendancePage from "./ClassAttendancePage";
import NewClassPage from "./NewClassPage";

// Rutas de la asistencia (E5). Se agregan al router en src/router.jsx. Van dentro del panel del
// curso (E3Layout), junto al syllabus, el cronograma y el material, y por ahora son solo del
// Profesor de la sección: registrar una clase (E5-01) y consultar cada una (E5-02). La API
// responde 403 a cualquier otro rol y 404 al SuperAdmin, que no tiene secciones propias.
export const attendanceRoutes = [
  {
    element: <E3Layout />,
    children: [
      {
        element: <OrgGuard roles={["professor"]} allowSuperadmin={false} />,
        children: [
          { path: "mis-cursos/:sectionId/asistencia", element: <AttendancePage /> },
          { path: "mis-cursos/:sectionId/asistencia/nueva", element: <NewClassPage /> },
          { path: "mis-cursos/:sectionId/asistencia/:classId", element: <ClassAttendancePage /> },
        ],
      },
    ],
  },
];
