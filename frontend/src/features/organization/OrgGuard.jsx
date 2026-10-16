import { Navigate, Outlet, useOutletContext } from "react-router-dom";

import { isSuperadmin } from "../platform/session";

// Solo el Admin de Universidad y el SuperAdmin administran facultades; cualquier
// otro rol (o sin sesión) vuelve a /login o /inicio, sin intentar cargar nada,
// igual que MyUniversityPage.
export default function OrgGuard() {
  const context = useOutletContext();
  const { session } = context;

  if (!session.authenticated) {
    return <Navigate to="/login" replace />;
  }
  if (!isSuperadmin(session) && !session.user.roles.includes("university_admin")) {
    return <Navigate to="/inicio" replace />;
  }

  return <Outlet context={context} />;
}
