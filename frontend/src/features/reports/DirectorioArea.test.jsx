import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider, useOutletContext } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import DirectorioArea from "./DirectorioArea";

afterEach(cleanup);

function Inside() {
  return <p>Resumen para {useOutletContext().session.user.email}</p>;
}

function renderArea(session) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { element: <DirectorioArea />, children: [{ path: "/directorio", element: <Inside /> }] },
          { path: "/directorio/login", element: <p>Login del Directorio</p> },
        ],
      },
    ],
    { initialEntries: ["/directorio"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe("DirectorioArea (E10)", () => {
  it("deja pasar al Directorio y le entrega la sesión a las pantallas del área", () => {
    renderArea({ authenticated: true, user: { email: "d@berline.cl", roles: ["directorio"], university: null } });

    expect(screen.getByText("Resumen para d@berline.cl")).toBeTruthy();
  });

  it("lleva a quien no es del Directorio a su inicio de sesión", () => {
    const router = renderArea({ authenticated: true, user: { email: "a@prueba.cl", roles: ["student"], university: { id: 1 } } });

    expect(router.state.location.pathname).toBe("/directorio/login");
    expect(screen.getByText("Login del Directorio")).toBeTruthy();
  });

  it("sin sesión también lo lleva al inicio de sesión", () => {
    expect(renderArea({ authenticated: false }).state.location.pathname).toBe("/directorio/login");
  });
});
