import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { Alert, Brand, Button, Field, Icon, PasswordField } from "./components/ui";
import { isSuperadmin } from "./session";

function loginError(error) {
  if (error.status === 403) return "No pudimos validar la solicitud. Recarga la página e intenta nuevamente.";
  if (error.data?.detail) return error.data.detail;
  if (error.status === 429) return "Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.";
  if (!error.status || error.status >= 500) return "No pudimos conectar con el servicio. Comprueba tu conexión e intenta nuevamente.";
  return "No se pudo iniciar sesión. Revisa los datos e intenta nuevamente.";
}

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
    <main className="sa-login bo-auth">
      <title>Acceso SuperAdmin · Berliné</title>
      <section className="bo-auth__panel" aria-labelledby="sa-login-title">
        <Brand ocean />
        <div className="bo-auth__form">
          <span className="bo-auth__access"><Icon name="lock" /> Acceso SuperAdmin</span>
          <h1 className="bo-page-title" id="sa-login-title">Bienvenido a Berliné</h1>
          <p className="bo-page-desc">Ingresa a tu espacio de administración.</p>
          {showSessionExpired && <p className="bo-alert bo-alert--warning" role="status">Tu sesión expiró. Inicia sesión nuevamente para continuar</p>}
          <form className="bo-form" onSubmit={handleSubmit} aria-label="Iniciar sesión como SuperAdmin" aria-busy={sending}>
            <Field label="Correo electrónico" name="email" type="email" autoComplete="username" placeholder="tu@correo.cl" required readOnly={sending} error={fieldErrors.email} />
            <PasswordField label="Contraseña" name="password" type="password" autoComplete="current-password" required readOnly={sending} error={fieldErrors.password} />
            {error && <Alert>{error}</Alert>}
            <Button type="submit" pending={sending} className="sa-button--full">{sending ? "Iniciando sesión…" : "Iniciar sesión"}<Icon name="arrow" /></Button>
            {sending && <span className="sa-sr-only" role="status">Verificando tus credenciales…</span>}
          </form>
          <p className="bo-auth__institutional">¿Perteneces a una universidad? <Link className="bo-link" to="/login">Acceso institucional <span aria-hidden="true">↗</span></Link></p>
        </div>
        <p className="bo-auth__footer">Berliné · Sistema de gestión académica</p>
      </section>
      <aside className="bo-auth__brand" aria-label="Administración Berliné">
        <div>
          <p className="sa-eyebrow">Una plataforma. Cada universidad.</p>
          <h2>La gestión académica<br /> empieza aquí.</h2>
          <p>Un espacio central para administrar las universidades y sus responsables.</p>
          <ul className="bo-auth__points">
            <li><Icon name="check" /> Registro y consulta de universidades</li>
            <li><Icon name="check" /> Gestión de administradores institucionales</li>
            <li><Icon name="check" /> Control de acceso por rol</li>
          </ul>
        </div>
        <span className="bo-sr-only">BERLINÉ / ADMINISTRACIÓN</span>
      </aside>
    </main>
  );
}
