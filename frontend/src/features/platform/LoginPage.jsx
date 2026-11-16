import { useEffect, useState } from "react";
import { Navigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import AuthLayout from "../../components/AuthLayout";
import { Button, Field, FormError, Notice, PasswordField } from "../../components/ui";
import { isInstitutional, isSuperadmin } from "./session";

// Inicio de sesión institucional, con el correo de la universidad (E1-10).
export default function LoginPage() {
  const { session, setSession, sessionExpired, clearSessionExpired } = useOutletContext();
  // Si se llegó aquí porque la sesión venció por inactividad (Entrega 3, sección 4.2), se avisa.
  const [showSessionExpired, setShowSessionExpired] = useState(sessionExpired);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  // Recién iniciada la sesión, el panel invita a cambiar la contraseña (E1-29).
  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    if (sessionExpired) {
      setShowSessionExpired(true);
      clearSessionExpired?.();
    }
  }, [sessionExpired, clearSessionExpired]);

  if (isInstitutional(session)) {
    return <Navigate to="/inicio" replace state={loggedIn ? { passwordPrompt: true } : undefined} />;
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
      setLoggedIn(true);
      setSession(data);
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo iniciar sesión. Intenta de nuevo.");
    } finally {
      setSending(false);
    }
  }

  return (
    <AuthLayout title="Iniciar sesión" subtitle="Con tu correo institucional">
      <title>Iniciar sesión · Berliné</title>
      {showSessionExpired && <Notice tone="warning">Tu sesión expiró. Inicia sesión nuevamente para continuar</Notice>}
      <form onSubmit={handleSubmit} aria-busy={sending || undefined}>
        <Field label="Correo institucional" name="email" type="email" autoComplete="username" spellCheck={false} autoCapitalize="none" required readOnly={sending} />
        <PasswordField label="Contraseña" name="password" autoComplete="current-password" required readOnly={sending} />
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" pending={sending}>
          Iniciar sesión
        </Button>
      </form>
    </AuthLayout>
  );
}
