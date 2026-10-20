import { useRef, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, Metric, MetricStrip, Notice, PageActions } from "../../components/ui";
import { adminError } from "./components/adminErrors";
import useSuperadminApi from "./hooks/useSuperadminApi";
import useUniversityResource from "./hooks/useUniversityResource";
import "./platform.css";

// Accesos que no están en el panel lateral (Panel, Universidades y Facultades ya lo están).
const LINKS = [
  { to: "/superadmin/universidades/nueva", label: "Registrar universidad", description: "Incorpora una institución con su nombre y dominio institucional." },
  { to: "/superadmin/universidades", label: "Gestionar administradores", description: "Elige una universidad para consultar y gestionar sus administradores." },
  // Cursos de todas las universidades (E2-06).
  { to: "/cursos", label: "Consultar cursos", description: "Cursos de todas las universidades, con su carrera y su estado." },
];

// Panel del SuperAdmin: cuántas universidades hay y en qué estado, accesos y cierre de sesión.
export default function SuperadminPage() {
  usePageTitle("Panel de la plataforma", [{ label: "Inicio" }]);
  const { setSession } = useOutletContext();
  const { request, isActive } = useSuperadminApi();
  const { data: universities, error: loadError } = useUniversityResource("/api/institutions/universities/");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const submitting = useRef(false);

  async function handleLogout() {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      await request("/api/accounts/superadmin/logout/", { method: "POST" }, { notifyExpiry: false });
      setSession({ authenticated: false });
    } catch (err) {
      if (!isActive()) return;
      setError(adminError(err, "No se pudo cerrar la sesión. Comprueba tu conexión e intenta nuevamente."));
    } finally {
      submitting.current = false;
      if (isActive()) setPending(false);
    }
  }

  const list = Array.isArray(universities) ? universities : null;
  const loading = !list && !loadError;
  const value = (count) => (list ? count : <span className="sga-dash">—</span>);
  const activeCount = list?.filter((university) => university.is_active).length;

  return (
    <div className="sga-page">
      <Notice tone="info">
        Estás en el espacio de administración de la plataforma. Cada universidad conserva su propia gestión institucional.
      </Notice>

      <MetricStrip>
        <Metric label="Universidades" value={value(list?.length)} caption="registradas" loading={loading} />
        <Metric label="Activas" value={value(activeCount)} caption="con acceso habilitado" loading={loading} />
        <Metric label="Desactivadas" value={value(list ? list.length - activeCount : null)} caption="sin acceso de sus usuarios" loading={loading} />
      </MetricStrip>

      <Card title="Accesos">
        <ul className="sga-platform-links">
          {LINKS.map((link) => (
            <li key={link.label}>
              <Link className="sga-link" to={link.to}>
                {link.label}
              </Link>
              <p className="sga-meta">{link.description}</p>
            </li>
          ))}
        </ul>
      </Card>

      {error && (
        <Notice tone="danger" title="No se pudo confirmar el cierre de sesión">
          {error}
        </Notice>
      )}
      <PageActions>
        <Button variant="secondary" icon="logout" pending={pending} onClick={handleLogout}>
          {pending ? "Cerrando sesión…" : "Cerrar sesión"}
        </Button>
      </PageActions>
    </div>
  );
}
