import OrgGuard from "../organization/OrgGuard";
import EditPeriodPage from "./EditPeriodPage";
import NewPeriodPage from "./NewPeriodPage";
import PeriodsPage from "./PeriodsPage";

// Rutas de períodos, cursos, secciones e inscripciones. Se agregan al router en src/router.jsx.
// Los períodos los administran el Admin de Universidad y el SuperAdmin, igual que las
// facultades, así que se reutiliza el mismo guard.
export const academicsRoutes = [
  {
    element: <OrgGuard />,
    children: [
      { path: "periodos", element: <PeriodsPage /> },
      { path: "periodos/nuevo", element: <NewPeriodPage /> },
      { path: "periodos/:id/editar", element: <EditPeriodPage /> },
    ],
  },
];
