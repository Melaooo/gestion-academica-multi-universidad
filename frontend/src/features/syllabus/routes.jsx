import { Navigate } from "react-router-dom";

import OrgGuard from "../organization/OrgGuard";
import CourseSchedulePage from "./CourseSchedulePage";
import E3Layout from "./E3Layout";
import MyCoursesPage from "./MyCoursesPage";

// Rutas de syllabus, cronograma y aprobación (E3). Se agregan al router en src/router.jsx.
// Todas usan el marco del Figma (E3Layout) en vez del encabezado de App:
// - Profesor: Mis cursos y, dentro de cada curso, su Cronograma.
// La API responde 403 a cualquier otro rol, incluido el SuperAdmin.
export const syllabusRoutes = [
  {
    element: <E3Layout />,
    handle: { standaloneLayout: true },
    children: [
      {
        element: <OrgGuard roles={["professor"]} allowSuperadmin={false} />,
        children: [
          { path: "mis-cursos", element: <MyCoursesPage /> },
          { path: "mis-cursos/:sectionId", element: <Navigate to="cronograma" replace /> },
          { path: "mis-cursos/:sectionId/cronograma", element: <CourseSchedulePage /> },
        ],
      },
    ],
  },
];
