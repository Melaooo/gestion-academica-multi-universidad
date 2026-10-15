import { useState } from "react";
import { Navigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { isInstitutional, isSuperadmin } from "./session";

// Inicio de sesión institucional, con el correo de la universidad (E1-10).
export default function LoginPage() {
  const { session, setSession } = useOutletContext();
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  if (isInstitutional(session)) {
    return <Navigate to="/inicio" replace />;
  }
  if (isSuperadmin(session)) {
    return <Navigate to="/superadmin" replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setError(null);
    try {
      const data = await apiFetch("/api/accounts/login/", {
        method: "POST",
        body: { email: form.get("email"), password: form.get("password") },
      });
      setSession(data);
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo iniciar sesión. Intenta de nuevo.");
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <h2>Iniciar sesión</h2>
      <p>
        <label>
          Correo institucional <input name="email" type="email" autoComplete="username" required />
        </label>
      </p>
      <p>
        <label>
          Contraseña <input name="password" type="password" autoComplete="current-password" required />
        </label>
      </p>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={sending}>
        Iniciar sesión
      </button>
    </form>
  );
}
