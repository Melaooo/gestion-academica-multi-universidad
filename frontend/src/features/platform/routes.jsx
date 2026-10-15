import SuperadminLoginPage from "./SuperadminLoginPage";
import SuperadminPage from "./SuperadminPage";

// Rutas de la plataforma: área SuperAdmin, universidades y sus administradores. Se agregan al router en src/router.jsx.
export const platformRoutes = [
  { path: "superadmin/login", element: <SuperadminLoginPage /> },
  { path: "superadmin", element: <SuperadminPage /> },
];
