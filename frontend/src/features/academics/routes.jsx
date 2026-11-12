import OrgGuard from "../organization/OrgGuard";
import E3Layout from "../syllabus/E3Layout";
import CourseDetailPage from "./CourseDetailPage";
import CoursesPage from "./CoursesPage";
import EditCoursePage from "./EditCoursePage";
import EditPeriodPage from "./EditPeriodPage";
import MyHistoryPage from "./MyHistoryPage";
import MySectionsPage from "./MySectionsPage";
import MySupportSectionsPage from "./MySupportSectionsPage";
import NewCoursePage from "./NewCoursePage";
import NewPeriodPage from "./NewPeriodPage";
import PeriodsPage from "./PeriodsPage";
import SectionEnrollmentsPage from "./SectionEnrollmentsPage";
import SectionStudentsPage from "./SectionStudentsPage";
import SectionSupportPage from "./SectionSupportPage";
import SectionsPage from "./SectionsPage";

// Rutas de períodos, cursos, secciones e inscripciones. Se agregan al router en src/router.jsx.
// Los períodos los administran el Admin de Universidad y el SuperAdmin, igual que las
// facultades, así que se reutiliza el mismo guard. Los cursos (E2-05) y las secciones (E2-12),
// el Admin de Carrera y el SuperAdmin, dentro del mismo marco del Figma que "Syllabus por
// aprobar" (E3Layout), porque para el Admin de Carrera son parte de la misma sección.
// Las secciones que el Profesor tiene asignadas, solo el Profesor (E2-20), los alumnos de cada
// una (E2-21) y sus ayudantes y correctores (E2-18). Las secciones donde un Ayudante o
// Corrector fue asignado, solo ellos (E2-18).
export const academicsRoutes = [
  {
    element: <OrgGuard />,
    children: [
      { path: "periodos", element: <PeriodsPage /> },
      { path: "periodos/nuevo", element: <NewPeriodPage /> },
      { path: "periodos/:id/editar", element: <EditPeriodPage /> },
    ],
  },
  {
    element: <E3Layout />,
    children: [
      {
        element: <OrgGuard roles={["program_admin"]} />,
        children: [
          { path: "cursos", element: <CoursesPage /> },
          { path: "cursos/nuevo", element: <NewCoursePage /> },
          { path: "cursos/:id", element: <CourseDetailPage /> },
          { path: "cursos/:id/editar", element: <EditCoursePage /> },
          { path: "secciones", element: <SectionsPage /> },
        ],
      },
      {
        // Las inscripciones son de cada Admin de Carrera: el SuperAdmin no tiene carrera propia.
        element: <OrgGuard roles={["program_admin"]} allowSuperadmin={false} />,
        children: [{ path: "secciones/:id/alumnos", element: <SectionEnrollmentsPage /> }],
      },
    ],
  },
  {
    element: <OrgGuard roles={["professor"]} allowSuperadmin={false} />,
    children: [
      { path: "mis-secciones", element: <MySectionsPage /> },
      { path: "mis-secciones/:sectionId/alumnos", element: <SectionStudentsPage /> },
      { path: "mis-secciones/:sectionId/apoyo", element: <SectionSupportPage /> },
    ],
  },
  {
    element: <OrgGuard roles={["teaching_assistant", "grader"]} allowSuperadmin={false} />,
    children: [{ path: "secciones-de-apoyo", element: <MySupportSectionsPage /> }],
  },
  // El historial académico propio del Alumno (E9-01): la API responde 403 a otro rol.
  {
    element: <OrgGuard roles={["student"]} allowSuperadmin={false} />,
    children: [{ path: "mi-historial", element: <MyHistoryPage /> }],
  },
];
