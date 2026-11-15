import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import RootRedirect from "./RootRedirect";

afterEach(cleanup);

// Dónde queda quien entra a la raíz del sitio según su sesión.
function landing(session) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { path: "/", element: <RootRedirect /> },
          { path: "/superadmin", element: <p>Panel SuperAdmin</p> },
          { path: "/directorio", element: <p>Panel Directorio</p> },
          { path: "/inicio", element: <p>Inicio institucional</p> },
          { path: "/login", element: <p>Inicio de sesión</p> },
        ],
      },
    ],
    { initialEntries: ["/"] },
  );
  render(<RouterProvider router={router} />);
  return router.state.location.pathname;
}

describe("RootRedirect", () => {
  it("lleva al SuperAdmin a su panel", () => {
    const path = landing({ authenticated: true, user: { email: "s@berline.cl", roles: ["superadmin"], university: null } });

    expect(path).toBe("/superadmin");
    expect(screen.getByText("Panel SuperAdmin")).toBeTruthy();
  });

  it("lleva al Directorio a su área", () => {
    expect(landing({ authenticated: true, user: { email: "d@berline.cl", roles: ["directorio"], university: null } })).toBe("/directorio");
  });

  it("lleva a un usuario de universidad a su inicio", () => {
    expect(landing({ authenticated: true, user: { email: "a@prueba.cl", roles: ["student"], university: { id: 1, name: "Prueba" } } })).toBe("/inicio");
  });

  it("sin sesión lleva al inicio de sesión", () => {
    expect(landing({ authenticated: false })).toBe("/login");
  });
});
