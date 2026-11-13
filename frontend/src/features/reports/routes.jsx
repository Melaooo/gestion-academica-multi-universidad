import OrgGuard from "../organization/OrgGuard";
import CourseGradeReportPage from "./CourseGradeReportPage";
import CourseGradeReportsPage from "./CourseGradeReportsPage";
import DirectorioArea from "./DirectorioArea";
import DirectorioLoginPage from "./DirectorioLoginPage";
import FacultyCoursesPerformancePage from "./FacultyCoursesPerformancePage";
import FacultyPerformancePage from "./FacultyPerformancePage";
import ProfessorReportPage from "./ProfessorReportPage";
import ProgramCoursesPerformancePage from "./ProgramCoursesPerformancePage";
import ProgramPerformancePage from "./ProgramPerformancePage";
import SectionGradeReportPage from "./SectionGradeReportPage";
import SummaryPage from "./SummaryPage";

// Rutas de los reportes (E10). Directorio: login propio y sus reportes; el índice del área es el
// resumen consolidado (E10-01 a E10-03) y el de desempeño docente (E10-07) va en su propia ruta.
// Admin de Facultad: reporte de notas por curso (E10-04).
// Admin de Universidad: rendimiento por facultad y por curso (E10-05), y por carrera y por curso (E10-06).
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
  {
    // Admin de Universidad y SuperAdmin: este elige la universidad en la pantalla (la API se la pide),
    // y llega hasta la tabla por curso, nunca al detalle por alumno.
    element: <OrgGuard />,
    children: [
      { path: "reportes/rendimiento", element: <FacultyPerformancePage /> },
      { path: "reportes/rendimiento/facultades/:facultyId", element: <FacultyCoursesPerformancePage /> },
      { path: "reportes/carreras", element: <ProgramPerformancePage /> },
      { path: "reportes/carreras/:programId", element: <ProgramCoursesPerformancePage /> },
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
