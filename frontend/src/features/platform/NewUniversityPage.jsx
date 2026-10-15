import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { apiFetch } from "../../api/client";

// Registro de una universidad con su nombre y dominio institucional (E1-03).
export default function NewUniversityPage() {
  const navigate = useNavigate();
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch("/api/institutions/universities/", {
        method: "POST",
        body: { name: form.get("name"), domain: form.get("domain") },
      });
      navigate("/superadmin/universidades");
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo registrar la universidad." });
      setSending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <h2>Registrar universidad</h2>
      <p>
        <label>
          Nombre <input name="name" required />
        </label>
      </p>
      {errors.name && <p role="alert">{errors.name.join(" ")}</p>}
      <p>
        <label>
          Dominio institucional <input name="domain" placeholder="uandes.cl" required />
        </label>
      </p>
      {errors.domain && <p role="alert">{errors.domain.join(" ")}</p>}
      {errors.detail && <p role="alert">{errors.detail}</p>}
      <button type="submit" disabled={sending}>
        Registrar
      </button>{" "}
      <Link to="/superadmin/universidades">Cancelar</Link>
    </form>
  );
}
