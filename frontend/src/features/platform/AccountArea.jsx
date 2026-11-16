import { Navigate, Outlet, useOutletContext } from "react-router-dom";

import { isDirectorio, isInstitutional } from "./session";

// Área de la cuenta propia (E1-29): entran los usuarios institucionales y el Directorio, que no
// tiene universidad. El SuperAdmin no entra: cambia su contraseña con `crear_superadmin`.
// Las pantallas del área reciben la misma sesión con useOutletContext().
export default function AccountArea() {
  const context = useOutletContext();

  if (!isInstitutional(context.session) && !isDirectorio(context.session)) {
    // Al cerrar la sesión o al vencer, cada uno vuelve a su login: el Directorio tiene el suyo.
    const login = context.lastSession && isDirectorio(context.lastSession) ? "/directorio/login" : "/login";
    return <Navigate to={login} replace />;
  }

  return <Outlet context={context} />;
}
