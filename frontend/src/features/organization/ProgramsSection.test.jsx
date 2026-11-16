import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { installDialogMock } from "../platform/test/dialog";
import ProgramsSection from "./ProgramsSection";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

// jsdom no implementa showModal(); el ConfirmDialog del sistema lo necesita.
installDialogMock();

const FACULTY = { id: 7, name: "Facultad de Ingeniería", is_active: true };
const CIVIL = { id: 3, name: "Ingeniería Civil", is_active: true, faculty: FACULTY };
const OLD = { id: 4, name: "Antigua", is_active: false, faculty: FACULTY };

function renderSection(props = {}) {
  return render(
    <MemoryRouter>
      <ProgramsSection facultyId={7} facultyName="Facultad de Ingeniería" facultyIsActive {...props} />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ProgramsSection (E1-16 a E1-19)", () => {
  it("lista las carreras, informa la lista a la ficha y ofrece crear una nueva", async () => {
    const onProgramsChange = vi.fn();
    apiFetch.mockResolvedValueOnce([CIVIL, OLD]);

    renderSection({ onProgramsChange });

    expect((await screen.findByRole("link", { name: "Ingeniería Civil" })).getAttribute("href")).toBe("/facultades/7/carreras/3");
    expect(screen.getByRole("link", { name: "Nueva carrera" }).getAttribute("href")).toBe("/facultades/7/carreras/nueva");
    expect(screen.getByText("2 de 2 carreras")).toBeTruthy();
    // La ficha se entera en un efecto, que puede correr después de que la tabla ya se ve.
    await waitFor(() => expect(onProgramsChange).toHaveBeenLastCalledWith([CIVIL, OLD]));
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/programs/?faculty=7");
  });

  it("anuncia el conteo al filtrar con la búsqueda", async () => {
    apiFetch.mockResolvedValueOnce([CIVIL, OLD]);

    renderSection();
    await screen.findByRole("link", { name: "Ingeniería Civil" });
    fireEvent.change(screen.getByLabelText("Buscar carrera"), { target: { value: "civil" } });

    const count = screen.getByRole("status");
    expect(count.textContent).toBe("1 de 2 carreras");
    expect(count.getAttribute("aria-live")).toBe("polite");
  });

  it("nombra la carrera en cada acción de fila y explica por qué una acción está deshabilitada", async () => {
    apiFetch.mockResolvedValueOnce([CIVIL, OLD]);

    renderSection();

    expect((await screen.findByRole("link", { name: "Editar Ingeniería Civil" })).getAttribute("href")).toBe(
      "/facultades/7/carreras/3/editar",
    );
    expect(screen.getByRole("button", { name: "Desactivar Ingeniería Civil" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reactivar Antigua" })).toBeTruthy();

    // Motivo de los botones deshabilitados, como texto oculto dentro del botón.
    const reasonOf = (button) => document.getElementById(button.getAttribute("aria-describedby")).textContent;
    const editOld = screen.getByRole("button", { name: "Editar Antigua" });
    expect(editOld.disabled).toBe(true);
    expect(reasonOf(editOld)).toBe("Primero reactívala para poder editarla.");
    const removeCivil = screen.getByRole("button", { name: "Eliminar Ingeniería Civil" });
    expect(removeCivil.disabled).toBe(true);
    expect(reasonOf(removeCivil)).toBe("Primero desactívala para poder eliminarla.");
    expect(screen.getByRole("button", { name: "Eliminar Antigua" }).getAttribute("aria-describedby")).toBeNull();
  });

  it("no ofrece crear carreras si la facultad está desactivada", async () => {
    apiFetch.mockResolvedValueOnce([CIVIL]);

    renderSection({ facultyIsActive: false });

    await screen.findByRole("link", { name: "Ingeniería Civil" });
    expect(screen.queryByRole("link", { name: "Nueva carrera" })).toBeNull();
  });

  it("desactiva una carrera solo después de confirmar", async () => {
    apiFetch.mockResolvedValueOnce([CIVIL]).mockResolvedValueOnce({ ...CIVIL, is_active: false });

    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar Ingeniería Civil" }));
    const dialog = screen.getByRole("dialog", { name: "¿Desactivar Ingeniería Civil?" });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Desactivar carrera" }));

    expect(await screen.findByRole("button", { name: "Reactivar Ingeniería Civil" })).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/programs/3/deactivate/", { method: "POST" });
  });

  it("elimina una carrera desactivada tras confirmar", async () => {
    apiFetch.mockResolvedValueOnce([OLD]).mockResolvedValueOnce(null);

    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "Eliminar Antigua" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Eliminar carrera" }));

    expect(await screen.findByText("Todavía no hay carreras registradas en esta facultad.")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/programs/4/", { method: "DELETE" });
  });
});

describe("ProgramsSection: casos de borde", () => {
  it("si las carreras no cargan, lo dice y avisa a la ficha que no hay lista", async () => {
    const onProgramsChange = vi.fn();
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }));
    renderSection({ onProgramsChange });

    expect(await screen.findByText("No se pudieron cargar las carreras.")).toBeTruthy();
    await waitFor(() => expect(onProgramsChange).toHaveBeenLastCalledWith(null));
  });

  it("al desactivar una carrera, las demás quedan igual", async () => {
    const ARQ = { id: 5, name: "Arquitectura", is_active: true, faculty: FACULTY };
    apiFetch.mockResolvedValueOnce([CIVIL, ARQ]).mockResolvedValueOnce({ ...CIVIL, is_active: false });
    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar Ingeniería Civil" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Desactivar carrera" }));

    expect(await screen.findByRole("button", { name: "Reactivar Ingeniería Civil" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desactivar Arquitectura" })).toBeTruthy();
  });

  it("si una acción falla, muestra el motivo de la API o uno general", async () => {
    apiFetch
      .mockResolvedValueOnce([CIVIL])
      .mockRejectedValueOnce(Object.assign(new Error("409"), { status: 409, data: { detail: "La facultad está desactivada." } }))
      .mockRejectedValueOnce(new Error("offline"));
    renderSection();

    fireEvent.click(await screen.findByRole("button", { name: "Desactivar Ingeniería Civil" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Desactivar carrera" }));
    expect(await screen.findByText("La facultad está desactivada.")).toBeTruthy();

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Desactivar Ingeniería Civil" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Desactivar carrera" }));
    expect(await screen.findByText("No se pudo completar la acción.")).toBeTruthy();
  });
});
