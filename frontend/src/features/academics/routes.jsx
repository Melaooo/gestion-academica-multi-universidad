import OrgGuard from "../organization/OrgGuard";
import CourseDetailPage from "./CourseDetailPage";
import CoursesPage from "./CoursesPage";
import EditPeriodPage from "./EditPeriodPage";
import NewCoursePage from "./NewCoursePage";
import NewPeriodPage from "./NewPeriodPage";
import PeriodsPage from "./PeriodsPage";

// Rutas de períodos, cursos, secciones e inscripciones. Se agregan al router en src/router.jsx.
// Los períodos los administran el Admin de Universidad y el SuperAdmin, igual que las
// facultades, así que se reutiliza el mismo guard. Los cursos, el Admin de Carrera y el
// SuperAdmin (E2-05).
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
    element: <OrgGuard roles={["program_admin"]} />,
    children: [
      { path: "cursos", element: <CoursesPage /> },
      { path: "cursos/nuevo", element: <NewCoursePage /> },
      { path: "cursos/:id", element: <CourseDetailPage /> },
    ],
  },
];
