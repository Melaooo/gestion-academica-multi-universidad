import NewUniversityAdminPage from "./NewUniversityAdminPage";
import NewUniversityPage from "./NewUniversityPage";
import SuperadminArea from "./SuperadminArea";
import SuperadminLoginPage from "./SuperadminLoginPage";
import SuperadminPage from "./SuperadminPage";
import UniversitiesPage from "./UniversitiesPage";
import UniversityPage from "./UniversityPage";

// Rutas de la plataforma: área SuperAdmin, universidades y sus administradores. Se agregan al router en src/router.jsx.
export const platformRoutes = [
  { path: "superadmin/login", element: <SuperadminLoginPage /> },
  {
    path: "superadmin",
    element: <SuperadminArea />,
    children: [
      { index: true, element: <SuperadminPage /> },
      { path: "universidades", element: <UniversitiesPage /> },
      { path: "universidades/nueva", element: <NewUniversityPage /> },
      { path: "universidades/:id", element: <UniversityPage /> },
      { path: "universidades/:id/administradores/nuevo", element: <NewUniversityAdminPage /> },
    ],
  },
];
