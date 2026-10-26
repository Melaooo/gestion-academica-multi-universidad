import OrgGuard from "../organization/OrgGuard";
import SectionEvaluationsPage from "./SectionEvaluationsPage";

// Rutas de evaluaciones y notas. Se agregan al router en src/router.jsx. Las evaluaciones y
// ponderaciones de una sección (E6-01 a E6-05) son del Profesor que la tiene asignada, como el
// resto de «Mis secciones».
export const gradesRoutes = [
  {
    element: <OrgGuard roles={["professor"]} allowSuperadmin={false} />,
    children: [{ path: "mis-secciones/:sectionId/evaluaciones", element: <SectionEvaluationsPage /> }],
  },
];
