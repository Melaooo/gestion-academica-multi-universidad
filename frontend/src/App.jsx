import { useCallback, useEffect, useState } from "react";
import { Outlet, useLocation, useMatches } from "react-router-dom";

import { apiFetch } from "./api/client";
import { onForbidden } from "./api/forbidden";
import AppShell from "./components/AppShell";
import { Button, Notice } from "./components/ui";
import { useUniversityPalette } from "./features/platform/palette";
import { isDirectorio, isSuperadmin } from "./features/platform/session";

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
  // Mensaje del último cierre de sesión que no llegó al servidor; lo muestra el marco.
  const [logoutError, setLogoutError] = useState(null);
  const { pathname } = useLocation();
  const standaloneLayout = useMatches().some((match) => match.handle?.standaloneLayout);
  // Los colores de la universidad de la sesión, en todas las pantallas (E1-30).
  useUniversityPalette(session);

  // El aviso es de la pantalla donde se intentó salir: al navegar, se descarta.
  useEffect(() => setLogoutError(null), [pathname]);

  const setSession = useCallback((data, { expired = false } = {}) => {
    setSessionExpired(expired);
    setSessionError(false);
    setSessionState(data);
  }, []);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  // La última sesión iniciada. Al salir o al vencer la sesión, las pantallas se vuelven a montar
  // sin el marco y ya sin usuario: así AccountArea sabe a qué login volver.
  const [lastSession, setLastSession] = useState(null);
  useEffect(() => {
    if (session?.authenticated) setLastSession(session);
  }, [session]);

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

  // La sesión vence tras 15 minutos sin actividad (Entrega 3, sección 4.2), y entonces la API
  // responde 403, igual que a una acción sin permiso. Ante un 403 se vuelve a consultar la sesión:
  // si ya no existe, las áreas llevan a su login, que avisa que expiró. Si la consulta no llega,
  // la sesión local se mantiene. El área del SuperAdmin lo comprueba por su cuenta
  // (SuperadminApiProvider).
  useEffect(() => {
    if (!session?.authenticated || isSuperadmin(session)) return undefined;
    let active = true;
    // Una sola consulta cuando varias solicitudes responden 403 a la vez.
    let checking = null;
    const stop = onForbidden(() => {
      checking ??= apiFetch("/api/accounts/session/")
        .then((current) => {
          if (active && !current.authenticated) setSession(current, { expired: true });
        })
        .catch(() => {})
        .finally(() => {
          checking = null;
        });
    });
    return () => {
      active = false;
      stop();
    };
  }, [session, setSession]);

  const retrySession = () => {
    setSession(null);
    setAttempt((current) => current + 1);
  };

  // El SuperAdmin cierra su sesión por su propio endpoint. Si el servidor respondió con un
  // error (por ejemplo, 403 porque la sesión ya venció), no queda sesión que cerrar y se sale
  // igual. Si la petición no llegó (sin red), la cookie puede seguir valiendo: la sesión local
  // se mantiene, el marco muestra el error y se relanza para que el botón que llamó lo sepa.
  async function handleLogout() {
    const path = isSuperadmin(session)
      ? "/api/accounts/superadmin/logout/"
      : isDirectorio(session)
        ? "/api/accounts/directorio/logout/"
        : "/api/accounts/logout/";
    setLogoutError(null);
    try {
      await apiFetch(path, { method: "POST" });
    } catch (error) {
      if (error.status === undefined) {
        setLogoutError("No se pudo cerrar la sesión. Comprueba tu conexión e intenta nuevamente.");
        throw error;
      }
    }
    setSession({ authenticated: false });
  }

  const context = { session, lastSession, setSession, sessionExpired, clearSessionExpired, sessionError, retrySession, logout: handleLogout };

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
    <AppShell session={session} onLogout={handleLogout} logoutError={logoutError}>
      {/* Las pantallas leen y cambian la sesión con useOutletContext(). */}
      <Outlet context={context} />
    </AppShell>
  );
}
