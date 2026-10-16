import InstitutionalArea from "../platform/InstitutionalArea";
import NewUniversityUserPage from "./NewUniversityUserPage";

// Rutas de administradores y usuarios de la universidad. Se agregan al router en src/router.jsx.
export const usersRoutes = [
  {
    element: <InstitutionalArea />,
    children: [{ path: "usuarios/nuevo", element: <NewUniversityUserPage /> }],
  },
];
