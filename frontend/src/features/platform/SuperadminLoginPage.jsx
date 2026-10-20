import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import AuthLayout from "../../components/AuthLayout";
import { Button, Field, FormError, Notice, PasswordField } from "../../components/ui";
import { isSuperadmin } from "./session";

function loginError(error) {
  if (error.status === 403) return "No pudimos validar la solicitud. Recarga la página e intenta nuevamente.";
  if (error.data?.detail) return error.data.detail;
  if (error.status === 429) return "Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.";
  if (!error.status || error.status >= 500) return "No pudimos conectar con el servicio. Comprueba tu conexión e intenta nuevamente.";
  return "No se pudo iniciar sesión. Revisa los datos e intenta nuevamente.";
}

// Inicio de sesión del SuperAdmin (E1-01) y aviso de sesión expirada (E1-02).
export default function SuperadminLoginPage() {
  const { session, setSession, sessionExpired, clearSessionExpired } = useOutletContext();
  const [showSessionExpired, setShowSessionExpired] = useState(sessionExpired);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);

  // Consumir el aviso global y conservarlo solo durante esta visita al login.
  useEffect(() => {
    if (sessionExpired) {
      setShowSessionExpired(true);
      clearSessionExpired?.();
    }
  }, [sessionExpired, clearSessionExpired]);

  if (isSuperadmin(session)) return <Navigate to="/superadmin" replace />;

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting.current) return;
    const form = new FormData(event.currentTarget);
    submitting.current = true;
    setSending(true);
    setError(null);
    setFieldErrors({});
    try {
      const data = await apiFetch("/api/accounts/superadmin/login/", {
        method: "POST",
        body: { email: form.get("email"), password: form.get("password") },
      });
      setSession(data);
    } catch (err) {
      const messages = {};
      for (const field of ["email", "password"]) {
        if (err.data?.[field]) messages[field] = Array.isArray(err.data[field]) ? err.data[field].join(" ") : err.data[field];
      }
      setFieldErrors(messages);
      setError(Object.keys(messages).length ? "Revisa los campos indicados para continuar." : loginError(err));
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  return (
    <AuthLayout
      title="Administración de la plataforma"
      subtitle="Acceso SuperAdmin"
      footer={
        <>
          ¿Perteneces a una universidad?{" "}
          <Link className="sga-link" to="/login">
            Acceso institucional
          </Link>
        </>
      }
    >
      <title>Administración de la plataforma · Berliné</title>
      {showSessionExpired && <Notice tone="warning">Tu sesión expiró. Inicia sesión nuevamente para continuar</Notice>}
      <form onSubmit={handleSubmit} aria-label="Iniciar sesión como SuperAdmin" aria-busy={sending}>
        <Field
          label="Correo electrónico"
          name="email"
          type="email"
          autoComplete="username"
          spellCheck={false}
          autoCapitalize="none"
          required
          readOnly={sending}
          error={fieldErrors.email}
        />
        <PasswordField
          label="Contraseña"
          name="password"
          autoComplete="current-password"
          required
          readOnly={sending}
          error={fieldErrors.password}
        />
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" pending={sending}>
          {sending ? "Iniciando sesión…" : "Iniciar sesión"}
        </Button>
        {sending && (
          <span className="sga-sr-only" role="status">
            Verificando tus credenciales…
          </span>
        )}
      </form>
    </AuthLayout>
  );
}
