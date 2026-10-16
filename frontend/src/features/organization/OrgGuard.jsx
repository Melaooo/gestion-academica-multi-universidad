import { Navigate, Outlet, useOutletContext } from "react-router-dom";

import { isSuperadmin } from "../platform/session";

// Deja pasar solo a quien tenga alguno de `roles`, y al SuperAdmin si `allowSuperadmin`
// (por defecto sí, porque el SuperAdmin ve y hace todo). Cualquier otro rol, o sin
// sesión, vuelve a /login o /inicio sin intentar cargar nada, igual que MyUniversityPage.
// Por defecto deja pasar al Admin de Universidad (y al SuperAdmin), para las rutas de
// facultades; /mi-facultad usa una instancia distinta, solo para el Admin de Facultad.
export default function OrgGuard({ roles = ["university_admin"], allowSuperadmin = true }) {
  const context = useOutletContext();
  const { session } = context;

  if (!session.authenticated) {
    return <Navigate to="/login" replace />;
  }
  const hasRole = roles.some((role) => session.user.roles.includes(role));
  if (!hasRole && !(allowSuperadmin && isSuperadmin(session))) {
    return <Navigate to="/inicio" replace />;
  }

  return <Outlet context={context} />;
}
