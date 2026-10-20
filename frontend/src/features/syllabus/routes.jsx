import { Navigate } from "react-router-dom";

import OrgGuard from "../organization/OrgGuard";
import CourseSchedulePage from "./CourseSchedulePage";
import CourseSyllabusPage from "./CourseSyllabusPage";
import E3Layout from "./E3Layout";
import MyCoursesPage from "./MyCoursesPage";
import ReviewQueuePage from "./ReviewQueuePage";
import ReviewStructurePage from "./ReviewStructurePage";

// Rutas de syllabus, cronograma y aprobación (E3). Se agregan al router en src/router.jsx.
// Van dentro del marco de App (AppShell); E3Layout carga las secciones del profesor y, dentro
// de un curso, pone el panel del curso:
// - Profesor y alumno: Mis cursos y, dentro de cada curso, Syllabus y Cronograma. Las mismas
//   pantallas muestran a cada uno lo suyo: el alumno solo ve lo aprobado (E3-13).
// - Admin de Carrera: Syllabus por aprobar, con las propuestas de syllabus y de cronograma.
// La API responde 403 a cualquier otro rol, incluido el SuperAdmin.
export const syllabusRoutes = [
  {
    element: <E3Layout />,
    children: [
      {
        element: <OrgGuard roles={["professor", "student"]} allowSuperadmin={false} />,
        children: [
          { path: "mis-cursos", element: <MyCoursesPage /> },
          { path: "mis-cursos/:sectionId", element: <Navigate to="syllabus" replace /> },
          { path: "mis-cursos/:sectionId/syllabus", element: <CourseSyllabusPage /> },
          { path: "mis-cursos/:sectionId/cronograma", element: <CourseSchedulePage /> },
        ],
      },
      {
        element: <OrgGuard roles={["program_admin"]} allowSuperadmin={false} />,
        children: [
          { path: "coordinacion/por-aprobar", element: <ReviewQueuePage /> },
          { path: "coordinacion/cronogramas/:id", element: <ReviewStructurePage /> },
        ],
      },
    ],
  },
];
