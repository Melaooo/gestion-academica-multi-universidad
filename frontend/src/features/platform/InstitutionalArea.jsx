import { Navigate, Outlet, useOutletContext } from "react-router-dom";

import { isInstitutional } from "./session";

// Área de los usuarios institucionales: solo entra quien pertenece a una universidad.
// Las pantallas del área reciben la misma sesión con useOutletContext().
export default function InstitutionalArea() {
  const context = useOutletContext();

  if (!isInstitutional(context.session)) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet context={context} />;
}
