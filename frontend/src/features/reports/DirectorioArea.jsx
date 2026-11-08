import { Navigate, Outlet, useOutletContext } from "react-router-dom";

import { isDirectorio } from "../platform/session";

// Área del Directorio (E10): solo entra quien tiene ese rol. Las pantallas del área
// reciben la misma sesión con useOutletContext(), igual que InstitutionalArea.
export default function DirectorioArea() {
  const context = useOutletContext();

  if (!isDirectorio(context.session)) {
    return <Navigate to="/directorio/login" replace />;
  }

  return <Outlet context={context} />;
}
