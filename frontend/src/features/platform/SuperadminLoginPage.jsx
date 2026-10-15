import { useState } from "react";
import { Navigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { isSuperadmin } from "./session";

// Inicio de sesión del SuperAdmin (E1-01).
export default function SuperadminLoginPage() {
  const { session, setSession } = useOutletContext();
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  if (isSuperadmin(session)) {
    return <Navigate to="/superadmin" replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setError(null);
    try {
      const data = await apiFetch("/api/accounts/superadmin/login/", {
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
      <h2>Iniciar sesión como SuperAdmin</h2>
      <p>
        <label>
          Correo <input name="email" type="email" autoComplete="username" required />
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
