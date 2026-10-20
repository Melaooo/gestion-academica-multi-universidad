import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PasswordField } from "../../components/ui";
afterEach(cleanup);
it.each(["current-password", "new-password"])("revela sin perder valor, atributos ni enviar (%s)", autoComplete => {
  const submit = vi.fn(event => event.preventDefault());
  render(<form onSubmit={submit}><PasswordField label="Contraseña" name="password" autoComplete={autoComplete} required hint="Ayuda" error="Error de campo" /></form>);
  const input = screen.getByLabelText("Contraseña");
  fireEvent.change(input, { target: { value: "  Clave exacta  " } });
  const describedBy = input.getAttribute("aria-describedby");
  fireEvent.click(screen.getByRole("button", { name: "Mostrar contraseña" }));
  expect(input.type).toBe("text");
  expect(screen.getByRole("button", { name: "Ocultar contraseña" }).getAttribute("aria-pressed")).toBe("true");
  expect(new FormData(input.form).get("password")).toBe("  Clave exacta  ");
  expect(input.autocomplete).toBe(autoComplete);expect(input.required).toBe(true);
  expect(input.getAttribute("aria-describedby")).toBe(describedBy);expect(input.getAttribute("aria-invalid")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Ocultar contraseña" }));
  expect(input.type).toBe("password");expect(input.value).toBe("  Clave exacta  ");expect(submit).not.toHaveBeenCalled();
});
it("bloquea revelar durante el envío", () => {
  const { rerender } = render(<PasswordField label="Contraseña" readOnly />);
  expect(screen.getByRole("button").disabled).toBe(true);
  rerender(<PasswordField label="Contraseña" disabled />);
  expect(screen.getByRole("button").disabled).toBe(true);
});
