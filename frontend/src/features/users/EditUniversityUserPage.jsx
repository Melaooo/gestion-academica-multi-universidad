import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { ROLE_NAMES } from "../platform/session";

const BASE_ROLES = ["professor", "student"];
const SUPPORT_ROLES = ["teaching_assistant", "grader"];

// Edición de los datos y los roles generales de un usuario de la universidad (E1-27).
export default function EditUniversityUserPage() {
  const { session } = useOutletContext();
  const { university, roles: sessionRoles } = session.user;
  const { id } = useParams();
  const navigate = useNavigate();
  const userUrl = `/api/users/${id}/`;
  const isAdmin = sessionRoles.includes("university_admin");
  const [user, setUser] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!isAdmin) {
      return;
    }
    apiFetch(userUrl)
      .then(setUser)
      .catch((err) =>
        setErrors({ detail: err.status === 404 ? "El usuario no existe." : "No se pudo cargar el usuario." }),
      );
  }, [isAdmin, userUrl]);

  if (!isAdmin) {
    return <Navigate to="/inicio" replace />;
  }

  // Los ayudantes y correctores se ofrecen si la universidad los usa o si el usuario ya los tiene.
  const availableRoles = [...BASE_ROLES, ...SUPPORT_ROLES].filter(
    (role) => BASE_ROLES.includes(role) || university.uses_support_roles || user?.roles.includes(role),
  );

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      const updated = await apiFetch(userUrl, {
        method: "PATCH",
        body: {
          email: form.get("email"),
          full_name: form.get("full_name"),
          nationality: form.get("nationality"),
          rut: form.get("rut"),
          address: form.get("address"),
          roles: form.getAll("roles"),
        },
      });
      navigate("/usuarios", { state: { message: `Usuario actualizado: ${updated.full_name}.` } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo guardar el usuario." });
      setSending(false);
    }
  }

  return (
    <section>
      <p>
        <Link to="/usuarios">Volver a los usuarios</Link>
      </p>
      <h2>Editar usuario</h2>
      {errors.detail && <p role="alert">{errors.detail}</p>}
      {user === null && !errors.detail && <p>Cargando…</p>}
      {user && (
        <form onSubmit={handleSubmit}>
          <p>
            <label>
              Nombre completo <input name="full_name" defaultValue={user.full_name} required />
            </label>
          </p>
          {errors.full_name && <p role="alert">{errors.full_name.join(" ")}</p>}
          <p>
            <label>
              Correo <input name="email" type="email" defaultValue={user.email} required />
            </label>
          </p>
          {errors.email && <p role="alert">{errors.email.join(" ")}</p>}
          <p>
            <label>
              Nacionalidad <input name="nationality" defaultValue={user.nationality} required />
            </label>
          </p>
          {errors.nationality && <p role="alert">{errors.nationality.join(" ")}</p>}
          <p>
            <label>
              RUT <input name="rut" defaultValue={user.rut} required />
            </label>
          </p>
          {errors.rut && <p role="alert">{errors.rut.join(" ")}</p>}
          <p>
            <label>
              Dirección <input name="address" defaultValue={user.address} required />
            </label>
          </p>
          {errors.address && <p role="alert">{errors.address.join(" ")}</p>}
          <fieldset>
            <legend>Roles</legend>
            {availableRoles.map((role) => (
              <label key={role}>
                <input type="checkbox" name="roles" value={role} defaultChecked={user.roles.includes(role)} />{" "}
                {ROLE_NAMES[role]}{" "}
              </label>
            ))}
          </fieldset>
          {errors.roles && <p role="alert">{errors.roles.join(" ")}</p>}
          <button type="submit" disabled={sending}>
            Guardar
          </button>{" "}
          <Link to="/usuarios">Cancelar</Link>
        </form>
      )}
    </section>
  );
}
