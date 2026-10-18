import { useCallback, useEffect, useState } from "react";
import { Outlet, useMatches } from "react-router-dom";

import { apiFetch } from "./api/client";

export default function App() {
  const [apiStatus, setApiStatus] = useState("comprobando…");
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
    apiFetch("/api/health/")
      .then((data) => { if (active) setApiStatus(data.status); })
      .catch(() => { if (active) setApiStatus("sin conexión"); });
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

  const context = {
    session, setSession, sessionExpired, clearSessionExpired, sessionError,
    retrySession: () => {
      setSession(null);
      setAttempt((current) => current + 1);
    },
  };
  // Cada feature puede proporcionar su layout sin acoplar App a sus componentes.
  if (standaloneLayout) return <Outlet context={context} />;

  return (
    <>
      <header>
        <h1>Berliné</h1>
        <small>API: {apiStatus}</small>
      </header>
      <main>
        {/* Las pantallas leen y cambian la sesión con useOutletContext(). */}
        {session && <Outlet context={context} />}
      </main>
    </>
  );
}
