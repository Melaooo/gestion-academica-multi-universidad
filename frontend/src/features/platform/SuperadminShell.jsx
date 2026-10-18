import { Outlet, useOutletContext } from "react-router-dom";
import { Alert, Brand, Button, LoadingState } from "./components/ui";
import "./superadmin.css";
import "./ocean.css";

// Contenedor visual E1-01/E1-02. App conserva el estado y el contrato de sesión.
export default function SuperadminShell() {
  const context = useOutletContext();
  const { session, sessionError, retrySession } = context;
  return (
    <div className="sa-root bo-app">
      {sessionError ? (
        <main className="sa-session-state">
          <Brand />
          <h1>No pudimos comprobar tu sesión</h1>
          <Alert>Comprueba tu conexión e intenta nuevamente. Si el problema continúa, el servicio puede no estar disponible.</Alert>
          <Button onClick={retrySession}>Reintentar</Button>
        </main>
      ) : session ? <Outlet context={context} /> : (
        <main className="sa-session-state"><Brand /><LoadingState>Comprobando tu sesión…</LoadingState></main>
      )}
    </div>
  );
}
