import EditFacultyPage from "./EditFacultyPage";
import FacultiesPage from "./FacultiesPage";
import FacultyPage from "./FacultyPage";
import MyFacultyPage from "./MyFacultyPage";
import NewFacultyAdminPage from "./NewFacultyAdminPage";
import NewFacultyPage from "./NewFacultyPage";
import OrgGuard from "./OrgGuard";

// Rutas de la organización institucional: facultades y carreras. Se agregan al router en src/router.jsx.
export const organizationRoutes = [
  {
    element: <OrgGuard />,
    children: [
      { path: "facultades", element: <FacultiesPage /> },
      { path: "facultades/nueva", element: <NewFacultyPage /> },
      { path: "facultades/:id", element: <FacultyPage /> },
      { path: "facultades/:id/editar", element: <EditFacultyPage /> },
      { path: "facultades/:id/administradores/nuevo", element: <NewFacultyAdminPage /> },
    ],
  },
  {
    element: <OrgGuard roles={["faculty_admin"]} allowSuperadmin={false} />,
    children: [{ path: "mi-facultad", element: <MyFacultyPage /> }],
  },
];
