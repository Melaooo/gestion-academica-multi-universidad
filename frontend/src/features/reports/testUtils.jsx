import { Outlet } from "react-router-dom";

// Apoyos de las pruebas de la feature. No es un archivo de pruebas: lo importan los *.test.jsx.
export function TestLayout({ context }) {
  return <Outlet context={context} />;
}
