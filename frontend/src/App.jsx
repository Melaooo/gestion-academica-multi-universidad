import { useCallback, useEffect, useState } from "react";
import { Outlet, useMatches } from "react-router-dom";

import { apiFetch } from "./api/client";
import AppShell from "./components/AppShell";
import { Button, Notice } from "./components/ui";
import { isSuperadmin } from "./features/platform/session";

// Raíz de la aplicación: consulta la sesión una vez y la comparte con las pantallas por
// useOutletContext(). Con sesión iniciada, las pantallas van dentro del marco (AppShell);
// sin sesión, las de acceso se dibujan solas. Una ruta con handle.standaloneLayout
// se dibuja sin el marco aunque haya sesión.
export default function App() {
  // null mientras se consulta; después, la respuesta de /api/accounts/session/.
  const [session, setSessionState] = useState(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionError, setSessionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const standaloneLayout = useMatches().some((match) => match.handle?.standaloneLayout);

  const setSession = useCallback((data, { expired = false } = {}) => {
    setSessionExpired(expired);
    setSessionError(false);
    setSessionState(data);
  }, []);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  useEffect(() => {
    let active = true;
    apiFetch("/api/accounts/session/")
      .then((data) => { if (active) setSession(data); })
      .catch(() => {
        if (active) {
          setSessionError(true);
          setSessionState({ authenticated: false });
        }
      });
    return () => { active = false; };
  }, [attempt, setSession]);

  const retrySession = () => {
    setSession(null);
    setAttempt((current) => current + 1);
  };

  // El SuperAdmin cierra su sesión por su propio endpoint. Si la petición falla, la sesión
  // local se cierra igual: la próxima consulta a /session/ dirá la verdad.
  async function handleLogout() {
    const path = isSuperadmin(session) ? "/api/accounts/superadmin/logout/" : "/api/accounts/logout/";
    try {
      await apiFetch(path, { method: "POST" });
    } catch {
      // Sin red o sesión ya vencida: no hay nada más que hacer que salir.
    }
    setSession({ authenticated: false });
  }

  const context = { session, setSession, sessionExpired, clearSessionExpired, sessionError, retrySession, logout: handleLogout };

  if (session === null) {
    return (
      <div className="sga-session-state" role="status">
        <span className="sga-spinner" aria-hidden="true" />
        <span>Comprobando tu sesión…</span>
      </div>
    );
  }

  if (sessionError && !session.authenticated) {
    return (
      <div className="sga-session-state">
        <Notice tone="danger" title="No pudimos comprobar tu sesión">
          Comprueba tu conexión e intenta nuevamente. Si el problema continúa, el servicio puede no estar disponible.
        </Notice>
        <Button variant="secondary" icon="refresh" onClick={retrySession}>
          Reintentar
        </Button>
      </div>
    );
  }

  if (standaloneLayout || !session.authenticated) {
    return <Outlet context={context} />;
  }

  return (
    <AppShell session={session} onLogout={handleLogout}>
      {/* Las pantallas leen y cambian la sesión con useOutletContext(). */}
      <Outlet context={context} />
    </AppShell>
  );
}
