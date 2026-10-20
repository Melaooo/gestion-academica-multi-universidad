import EditFacultyPage from "./EditFacultyPage";
import EditProgramAdminPage from "./EditProgramAdminPage";
import EditProgramPage from "./EditProgramPage";
import FacultiesPage from "./FacultiesPage";
import FacultyPage from "./FacultyPage";
import MyFacultyPage from "./MyFacultyPage";
import NewFacultyAdminPage from "./NewFacultyAdminPage";
import MyProgramPage from "./MyProgramPage";
import NewFacultyPage from "./NewFacultyPage";
import NewProgramAdminPage from "./NewProgramAdminPage";
import NewProgramPage from "./NewProgramPage";
import OrgGuard from "./OrgGuard";
import ProgramPage from "./ProgramPage";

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
  {
    element: <OrgGuard roles={["program_admin"]} allowSuperadmin={false} />,
    children: [{ path: "mi-carrera", element: <MyProgramPage /> }],
  },
  {
    // Las carreras las administra el Admin de Facultad además del de Universidad.
    element: <OrgGuard roles={["faculty_admin", "university_admin"]} />,
    children: [
      { path: "facultades/:id/carreras/nueva", element: <NewProgramPage /> },
      { path: "facultades/:id/carreras/:programId", element: <ProgramPage /> },
      { path: "facultades/:id/carreras/:programId/editar", element: <EditProgramPage /> },
      { path: "facultades/:id/carreras/:programId/administradores/nuevo", element: <NewProgramAdminPage /> },
      { path: "facultades/:id/administradores-carrera/:adminId/editar", element: <EditProgramAdminPage /> },
    ],
  },
];
