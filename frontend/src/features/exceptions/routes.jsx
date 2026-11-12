import OrgGuard from "../organization/OrgGuard";
import SectionExceptionsPage from "./SectionExceptionsPage";

// Rutas de las excepciones después del cierre del acta (E7-06 a E7-10). Se agregan al router en
// src/router.jsx. El Profesor pide una excepción para una nota oficial de su sección (E7-06) y
// consulta el estado de sus solicitudes (E7-07) en la misma pantalla, como el resto de «Mis
// secciones».
export const exceptionsRoutes = [
  {
    element: <OrgGuard roles={["professor"]} allowSuperadmin={false} />,
    children: [{ path: "mis-secciones/:sectionId/excepciones", element: <SectionExceptionsPage /> }],
  },
];
