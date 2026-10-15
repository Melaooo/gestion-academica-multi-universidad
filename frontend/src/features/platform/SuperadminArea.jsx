import { Navigate, Outlet, useOutletContext } from "react-router-dom";

import { isSuperadmin } from "./session";

// Área de administración de la plataforma: solo entra un SuperAdmin. Las pantallas
// del área reciben la misma sesión con useOutletContext().
export default function SuperadminArea() {
  const context = useOutletContext();

  if (!isSuperadmin(context.session)) {
    return <Navigate to="/superadmin/login" replace />;
  }

  return <Outlet context={context} />;
}
