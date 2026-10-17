import { useState } from "react";
import { Link, Navigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { ROLE_NAMES } from "../platform/session";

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

  if (!roles.includes("university_admin")) {
    return <Navigate to="/inicio" replace />;
  }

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
    }
    setSending(false);
  }

  return (
    <form onSubmit={handleSubmit}>
      <p>
        <Link to="/usuarios">Volver a los usuarios</Link>
      </p>
      <h2>Registrar usuario de {university.name}</h2>
      {registered && <p role="status">Se registró a {registered.full_name}.</p>}
      <p>
        <label>
          Nombre completo <input name="full_name" required />
        </label>
      </p>
      {errors.full_name && <p role="alert">{errors.full_name.join(" ")}</p>}
      <p>
        <label>
          Correo <input name="email" type="email" required />
        </label>
      </p>
      {errors.email && <p role="alert">{errors.email.join(" ")}</p>}
      <p>
        <label>
          Nacionalidad <input name="nationality" required />
        </label>
      </p>
      {errors.nationality && <p role="alert">{errors.nationality.join(" ")}</p>}
      <p>
        <label>
          RUT <input name="rut" placeholder="12.345.678-5" required />
        </label>
      </p>
      {errors.rut && <p role="alert">{errors.rut.join(" ")}</p>}
      <p>
        <label>
          Dirección <input name="address" required />
        </label>
      </p>
      {errors.address && <p role="alert">{errors.address.join(" ")}</p>}
      <fieldset>
        <legend>Roles</legend>
        {availableRoles.map((role) => (
          <label key={role}>
            <input type="checkbox" name="roles" value={role} /> {ROLE_NAMES[role]}{" "}
          </label>
        ))}
      </fieldset>
      {errors.roles && <p role="alert">{errors.roles.join(" ")}</p>}
      <p>
        <label>
          Contraseña inicial <input name="password" type="password" autoComplete="new-password" required />
        </label>
      </p>
      <p>El usuario inicia sesión con esta contraseña; compártela por un medio seguro.</p>
      {errors.password && <p role="alert">{errors.password.join(" ")}</p>}
      {errors.detail && <p role="alert">{errors.detail}</p>}
      <button type="submit" disabled={sending}>
        Registrar
      </button>
    </form>
  );
}
