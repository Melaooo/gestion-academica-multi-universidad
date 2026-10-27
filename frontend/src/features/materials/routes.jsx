import OrgGuard from "../organization/OrgGuard";
import E3Layout from "../syllabus/E3Layout";
import MaterialPage from "./MaterialPage";

// Rutas del material del curso (E4). Se agregan al router en src/router.jsx.
// - Profesor: dentro del panel del curso (E3Layout), junto al syllabus y el cronograma.
// - Ayudante: desde Secciones de apoyo, fuera del panel, porque no entra a Mis cursos.
// Ver el material como alumno es de E4-05. La API responde 403 a cualquier otro rol y 404 al
// SuperAdmin, que no tiene secciones propias.
export const materialsRoutes = [
  {
    element: <E3Layout />,
    children: [
      {
        element: <OrgGuard roles={["professor"]} allowSuperadmin={false} />,
        children: [{ path: "mis-cursos/:sectionId/material", element: <MaterialPage /> }],
      },
    ],
  },
  {
    element: <OrgGuard roles={["teaching_assistant"]} allowSuperadmin={false} />,
    children: [{ path: "secciones-de-apoyo/:sectionId/material", element: <MaterialPage from="support" /> }],
  },
];
