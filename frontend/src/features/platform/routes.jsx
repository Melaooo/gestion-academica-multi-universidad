import AccountArea from "./AccountArea";
import ChangePasswordPage from "./ChangePasswordPage";
import DirectorioPage from "./DirectorioPage";
import EditDirectorioPage from "./EditDirectorioPage";
import EditUniversityPage from "./EditUniversityPage";
import HomePage from "./HomePage";
import InstitutionalArea from "./InstitutionalArea";
import LoginPage from "./LoginPage";
import MyUniversityPage from "./MyUniversityPage";
import NewDirectorioPage from "./NewDirectorioPage";
import NewUniversityAdminPage from "./NewUniversityAdminPage";
import NewUniversityPage from "./NewUniversityPage";
import RootRedirect from "./RootRedirect";
import SuperadminArea from "./SuperadminArea";
import SuperadminLoginPage from "./SuperadminLoginPage";
import SuperadminPage from "./SuperadminPage";
import UniversitiesPage from "./UniversitiesPage";
import UniversityPage from "./UniversityPage";

// Rutas de la plataforma: inicio de sesión institucional, cambio de la contraseña propia,
// área SuperAdmin, universidades y sus administradores, y cuentas del Directorio. Se agregan al router en
// src/router.jsx. Las pantallas de acceso se dibujan sin el marco (standaloneLayout);
// el resto va dentro de AppShell.
export const platformRoutes = [
  { index: true, element: <RootRedirect /> },
  { path: "login", element: <LoginPage />, handle: { standaloneLayout: true } },
  { path: "superadmin/login", element: <SuperadminLoginPage />, handle: { standaloneLayout: true } },
  {
    element: <InstitutionalArea />,
    children: [
      { path: "inicio", element: <HomePage /> },
      { path: "mi-universidad", element: <MyUniversityPage /> },
    ],
  },
  {
    // Cambiar la contraseña propia: los usuarios institucionales y también el Directorio.
    element: <AccountArea />,
    children: [{ path: "mi-cuenta/contrasena", element: <ChangePasswordPage /> }],
  },
  {
    path: "superadmin",
    element: <SuperadminArea />,
    children: [
      { index: true, element: <SuperadminPage /> },
      { path: "universidades", element: <UniversitiesPage /> },
      { path: "universidades/nueva", element: <NewUniversityPage /> },
      { path: "universidades/:id", element: <UniversityPage /> },
      { path: "universidades/:id/editar", element: <EditUniversityPage /> },
      { path: "universidades/:id/administradores/nuevo", element: <NewUniversityAdminPage /> },
      { path: "directorio", element: <DirectorioPage /> },
      { path: "directorio/nuevo", element: <NewDirectorioPage /> },
      { path: "directorio/:id/editar", element: <EditDirectorioPage /> },
    ],
  },
];
