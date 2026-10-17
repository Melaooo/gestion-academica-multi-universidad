import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import MyFacultyPage from "./MyFacultyPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const session = {
  authenticated: true,
  user: {
    email: "decano@prueba.cl",
    roles: ["faculty_admin"],
    university: { id: 1, name: "Prueba" },
    faculty: { id: 7, name: "Facultad de Ingeniería" },
  },
};

function renderPage() {
  const router = createMemoryRouter(
    [{ element: <Outlet context={{ session }} />, children: [{ path: "/mi-facultad", element: <MyFacultyPage /> }] }],
    { initialEntries: ["/mi-facultad"] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("MyFacultyPage (E1-20)", () => {
  it("muestra la facultad del Admin de Facultad", async () => {
    apiFetch.mockResolvedValueOnce({ id: 7, name: "Facultad de Ingeniería", is_active: true });
    apiFetch.mockResolvedValueOnce([]);
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByRole("heading", { name: "Facultad de Ingeniería" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/my-faculty/");
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/programs/?faculty=7");
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/program-admins/?faculty=7");
  });

  it("informa si el usuario no administra ninguna facultad", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("403"), { status: 403, data: { detail: "No administras ninguna facultad." } }),
    );

    renderPage();

    expect(await screen.findByText("No administras ninguna facultad.")).toBeTruthy();
  });

  it("avisa si la facultad está desactivada", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("403"), { status: 403, data: { detail: "Tu facultad está desactivada." } }),
    );

    renderPage();

    expect(await screen.findByText("Tu facultad está desactivada.")).toBeTruthy();
  });
});
