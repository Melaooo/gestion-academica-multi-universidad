import OrgGuard from "../organization/OrgGuard";
import CourseGradeReportPage from "./CourseGradeReportPage";
import CourseGradeReportsPage from "./CourseGradeReportsPage";
import DirectorioArea from "./DirectorioArea";
import DirectorioLoginPage from "./DirectorioLoginPage";
import ProfessorReportPage from "./ProfessorReportPage";
import SectionGradeReportPage from "./SectionGradeReportPage";
import SummaryPage from "./SummaryPage";

// Rutas de los reportes (E10). Directorio: login propio y sus reportes; el índice del área es el
// resumen consolidado (E10-01 a E10-03) y el de desempeño docente (E10-07) va en su propia ruta.
// Admin de Facultad: reporte de notas por curso (E10-04).
export const reportsRoutes = [
  {
    // Solo el Admin de Facultad, como /mi-facultad y /actas: el SuperAdmin no administra ninguna
    // facultad, y la API le responde 403.
    element: <OrgGuard roles={["faculty_admin"]} allowSuperadmin={false} />,
    children: [
      { path: "reportes/notas", element: <CourseGradeReportsPage /> },
      { path: "reportes/notas/cursos/:courseId", element: <CourseGradeReportPage /> },
      { path: "reportes/notas/cursos/:courseId/secciones/:sectionId", element: <SectionGradeReportPage /> },
    ],
  },
  { path: "directorio/login", element: <DirectorioLoginPage />, handle: { standaloneLayout: true } },
  {
    path: "directorio",
    element: <DirectorioArea />,
    children: [
      { index: true, element: <SummaryPage /> },
      { path: "profesores", element: <ProfessorReportPage /> },
    ],
  },
];
