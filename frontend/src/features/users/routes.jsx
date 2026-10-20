import InstitutionalArea from "../platform/InstitutionalArea";
import EditUniversityUserPage from "./EditUniversityUserPage";
import NewUniversityUserPage from "./NewUniversityUserPage";
import UsersPage from "./UsersPage";

// Rutas de administradores y usuarios de la universidad. Se agregan al router en src/router.jsx.
export const usersRoutes = [
  {
    element: <InstitutionalArea />,
    children: [
      { path: "usuarios", element: <UsersPage /> },
      { path: "usuarios/nuevo", element: <NewUniversityUserPage /> },
      { path: "usuarios/:id/editar", element: <EditUniversityUserPage /> },
    ],
  },
];
