import OrgGuard from "../organization/OrgGuard";
import E3Layout from "../syllabus/E3Layout";
import MaterialPage from "./MaterialPage";

// Rutas del material del curso (E4). Se agregan al router en src/router.jsx.
// - Profesor y alumno: dentro del panel del curso (E3Layout), junto al syllabus y el cronograma.
//   La misma pantalla muestra a cada uno lo suyo, según lo que diga la API.
// - Ayudante: desde Secciones de apoyo, fuera del panel, porque no entra a Mis cursos.
// - Alumno, desde su historial académico (E9-04 y E9-05): el material de una sección anterior, con la
//   misma pantalla y la misma API; la inscripción activa es lo que le da acceso, no el período.
// La API responde 403 a cualquier otro rol y 404 al SuperAdmin, que no tiene secciones propias.
export const materialsRoutes = [
  {
    element: <E3Layout />,
    children: [
      {
        element: <OrgGuard roles={["professor", "student"]} allowSuperadmin={false} />,
        children: [{ path: "mis-cursos/:sectionId/material", element: <MaterialPage /> }],
      },
    ],
  },
  {
    element: <OrgGuard roles={["student"]} allowSuperadmin={false} />,
    children: [{ path: "mi-historial/:sectionId/material", element: <MaterialPage from="history" /> }],
  },
  {
    element: <OrgGuard roles={["teaching_assistant"]} allowSuperadmin={false} />,
    children: [{ path: "secciones-de-apoyo/:sectionId/material", element: <MaterialPage from="support" /> }],
  },
];
