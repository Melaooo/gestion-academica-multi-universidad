import OrgGuard from "../organization/OrgGuard";
import CourseDetailPage from "./CourseDetailPage";
import CoursesPage from "./CoursesPage";
import EditPeriodPage from "./EditPeriodPage";
import NewCoursePage from "./NewCoursePage";
import NewPeriodPage from "./NewPeriodPage";
import PeriodsPage from "./PeriodsPage";
import SectionsPage from "./SectionsPage";

// Rutas de períodos, cursos, secciones e inscripciones. Se agregan al router en src/router.jsx.
// Los períodos los administran el Admin de Universidad y el SuperAdmin, igual que las
// facultades, así que se reutiliza el mismo guard. Los cursos (E2-05) y las secciones (E2-12),
// el Admin de Carrera y el SuperAdmin.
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
      { path: "secciones", element: <SectionsPage /> },
    ],
  },
];
