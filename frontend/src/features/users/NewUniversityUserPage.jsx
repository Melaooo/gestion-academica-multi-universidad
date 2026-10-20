import { useState } from "react";
import { Navigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, Field, FormError, FormGrid, Notice, PageActions, PasswordField, focusFirstError } from "../../components/ui";
import RolesFieldset from "./RolesFieldset";

const BASE_ROLES = ["professor", "student"];
const SUPPORT_ROLES = ["teaching_assistant", "grader"];

// Registro de un profesor, alumno, ayudante o corrector de la universidad (E1-25).
export default function NewUniversityUserPage() {
  const { session } = useOutletContext();
  const { university, roles } = session.user;
  // Los ayudantes y correctores solo se ofrecen si la universidad los usa (E1-09).
  const availableRoles = university.uses_support_roles ? [...BASE_ROLES, ...SUPPORT_ROLES] : BASE_ROLES;
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [registered, setRegistered] = useState(null);
  const [sending, setSending] = useState(false);

  usePageTitle("Nuevo usuario", [
    { label: "Inicio", to: "/inicio" },
    { label: "Usuarios", to: "/usuarios" },
    { label: "Nuevo usuario" },
  ]);

  if (!roles.includes("university_admin")) {
    return <Navigate to="/inicio" replace />;
  }

  const fieldError = (name) => errors[name]?.join(" ");

  async function handleSubmit(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSending(true);
    setErrors({});
    setRegistered(null);
    try {
      const user = await apiFetch("/api/users/", {
        method: "POST",
        body: {
          email: form.get("email"),
          password: form.get("password"),
          full_name: form.get("full_name"),
          nationality: form.get("nationality"),
          rut: form.get("rut"),
          address: form.get("address"),
          roles: form.getAll("roles"),
        },
      });
      setRegistered(user);
      formElement.reset();
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo registrar el usuario." });
      requestAnimationFrame(() => focusFirstError(formElement));
    }
    setSending(false);
  }

  return (
    <div className="sga-page">
      {registered && (
        <Notice
          tone="success"
          title={`Se registró a ${registered.full_name}.`}
          action={
            <Button variant="secondary" to="/usuarios">
              Ver usuarios
            </Button>
          }
        >
          Puedes registrar otro usuario con el mismo formulario.
        </Notice>
      )}
      <form onSubmit={handleSubmit}>
        <Card title="Datos del usuario" meta={university.name}>
          <FormGrid>
            <Field label="Nombre completo" name="full_name" autoComplete="off" required error={fieldError("full_name")} />
            <Field label="Correo" name="email" type="email" autoComplete="off" spellCheck={false} autoCapitalize="none" required error={fieldError("email")} />
            <Field label="Nacionalidad" name="nationality" required error={fieldError("nationality")} />
            <Field label="RUT" name="rut" hint="Ej.: 12.345.678-5" spellCheck={false} autoCapitalize="none" required error={fieldError("rut")} />
            <Field label="Dirección" name="address" required error={fieldError("address")} />
            <PasswordField
              label="Contraseña inicial"
              name="password"
              autoComplete="new-password"
              required
              hint="El usuario inicia sesión con esta contraseña; compártela por un medio seguro."
              error={fieldError("password")}
            />
            <RolesFieldset roles={availableRoles} error={fieldError("roles")} />
            {errors.detail && (
              <div className="sga-span">
                <FormError>{errors.detail}</FormError>
              </div>
            )}
          </FormGrid>
        </Card>
        <PageActions>
          <Button type="submit" size="lg" pending={sending}>
            Crear usuario
          </Button>
          <Button variant="secondary" size="lg" to="/usuarios">
            Cancelar
          </Button>
        </PageActions>
      </form>
    </div>
  );
}
