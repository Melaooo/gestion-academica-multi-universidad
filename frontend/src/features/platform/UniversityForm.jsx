import { useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";

// Formulario para editar una universidad: nombre y dominio (E1-05) y roles de apoyo
// (E1-09). Lo usa el Admin de Universidad; SuperAdmin usa UniversityEditor.
// onSaved recibe la universidad guardada.
export default function UniversityForm({ university, onSaved, cancelTo }) {
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const domain = form.get("domain").trim().toLowerCase();
    // Al cambiar el dominio cambia el correo de todos los usuarios de la universidad.
    if (
      domain !== university.domain &&
      !window.confirm(
        `Al cambiar el dominio, todos los usuarios de ${university.name} pasarán a iniciar sesión ` +
          `con un correo @${domain}, con la misma parte antes del arroba. ¿Continuar?`,
      )
    ) {
      return;
    }
    setSending(true);
    setErrors({});
    try {
      const saved = await apiFetch(`/api/institutions/universities/${university.id}/`, {
        method: "PATCH",
        body: {
          name: form.get("name"),
          domain,
          uses_support_roles: form.get("uses_support_roles") === "on",
        },
      });
      onSaved(saved);
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudieron guardar los cambios." });
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <p>
        <label>
          Nombre <input name="name" defaultValue={university.name} required />
        </label>
      </p>
      {errors.name && <p role="alert">{errors.name.join(" ")}</p>}
      <p>
        <label>
          Dominio institucional <input name="domain" defaultValue={university.domain} required />
        </label>
      </p>
      {errors.domain && <p role="alert">{errors.domain.join(" ")}</p>}
      <p>
        <label>
          <input name="uses_support_roles" type="checkbox" defaultChecked={university.uses_support_roles} /> Usa
          ayudantes y correctores
        </label>
        <br />
        <small>Si se desactiva, no se pueden asignar nuevos ayudantes ni correctores en sus secciones.</small>
      </p>
      {errors.uses_support_roles && <p role="alert">{errors.uses_support_roles.join(" ")}</p>}
      {errors.detail && <p role="alert">{errors.detail}</p>}
      <button type="submit" disabled={sending}>
        Guardar
      </button>
      {cancelTo && (
        <>
          {" "}
          <Link to={cancelTo}>Cancelar</Link>
        </>
      )}
    </form>
  );
}
