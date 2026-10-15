import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";

// Registro de un Admin de Universidad con su correo y una contraseña inicial (E1-07).
export default function NewUniversityAdminPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const universityUrl = `/api/institutions/universities/${id}/`;
  const universityPath = `/superadmin/universidades/${id}`;
  const [university, setUniversity] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch(universityUrl)
      .then(setUniversity)
      .catch(() => setErrors({ detail: "No se pudo cargar la universidad." }));
  }, [universityUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(`${universityUrl}admins/`, {
        method: "POST",
        body: { email: form.get("email"), password: form.get("password") },
      });
      navigate(universityPath);
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo registrar el administrador." });
      setSending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <h2>Registrar administrador{university && ` de ${university.name}`}</h2>
      <p>
        <label>
          Correo{" "}
          <input name="email" type="email" placeholder={university ? `nombre@${university.domain}` : ""} required />
        </label>
      </p>
      {errors.email && <p role="alert">{errors.email.join(" ")}</p>}
      <p>
        <label>
          Contraseña inicial <input name="password" type="password" autoComplete="new-password" required />
        </label>
      </p>
      <p>El administrador inicia sesión con esta contraseña; compártela por un medio seguro.</p>
      {errors.password && <p role="alert">{errors.password.join(" ")}</p>}
      {errors.detail && <p role="alert">{errors.detail}</p>}
      <button type="submit" disabled={sending}>
        Registrar
      </button>{" "}
      <Link to={universityPath}>Cancelar</Link>
    </form>
  );
}
