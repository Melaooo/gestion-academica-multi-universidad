import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";

import { apiFetch } from "./api/client";

export default function App() {
  const [apiStatus, setApiStatus] = useState("comprobando…");
  // null mientras se consulta; después, la respuesta de /api/accounts/session/.
  const [session, setSession] = useState(null);

  useEffect(() => {
    apiFetch("/api/health/")
      .then((data) => setApiStatus(data.status))
      .catch(() => setApiStatus("sin conexión"));
    apiFetch("/api/accounts/session/")
      .then(setSession)
      .catch(() => setSession({ authenticated: false }));
  }, []);

  return (
    <>
      <header>
        <h1>Berliné</h1>
        <small>API: {apiStatus}</small>
      </header>
      <main>
        {/* Las pantallas leen y cambian la sesión con useOutletContext(). */}
        {session && <Outlet context={{ session, setSession }} />}
      </main>
    </>
  );
}
