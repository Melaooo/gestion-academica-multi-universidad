import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";

import { apiFetch } from "./api/client";

export default function App() {
  const [apiStatus, setApiStatus] = useState("comprobando…");

  useEffect(() => {
    apiFetch("/api/health/")
      .then((data) => setApiStatus(data.status))
      .catch(() => setApiStatus("sin conexión"));
  }, []);

  return (
    <>
      <header>
        <h1>Berliné</h1>
        <small>API: {apiStatus}</small>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}
