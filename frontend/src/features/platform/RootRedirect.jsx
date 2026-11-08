import { Navigate, useOutletContext } from "react-router-dom";

import { isDirectorio, isInstitutional, isSuperadmin } from "./session";

// La raíz del sitio lleva al inicio de quien tiene la sesión, o al inicio de sesión.
export default function RootRedirect() {
  const { session } = useOutletContext();

  if (isSuperadmin(session)) {
    return <Navigate to="/superadmin" replace />;
  }
  if (isDirectorio(session)) {
    return <Navigate to="/directorio" replace />;
  }
  return <Navigate to={isInstitutional(session) ? "/inicio" : "/login"} replace />;
}
