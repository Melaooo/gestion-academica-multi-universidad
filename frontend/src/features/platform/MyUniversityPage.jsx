import { useEffect, useState } from "react";
import { Navigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, DataTable, ErrorBlock, LoadingRows, Metric, MetricStrip, Notice } from "../../components/ui";
import { paletteLabel } from "./palette";
import UniversityForm from "./UniversityForm";

const SUMMARY_COLUMNS = [
  { key: "field", label: "Campo", width: "40%", header: true },
  { key: "value", label: "Valor" },
];

// Datos y configuración de la universidad, para su Admin de Universidad (E1-05, E1-09 y E1-30).
export default function MyUniversityPage() {
  const { session, setSession } = useOutletContext();
  const isAdmin = session.user.roles.includes("university_admin");
  const universityUrl = `/api/institutions/universities/${session.user.university.id}/`;
  const [university, setUniversity] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [attempt, setAttempt] = useState(0);
  usePageTitle("Mi universidad", [{ label: "Inicio", to: "/inicio" }, { label: "Mi universidad" }]);

  useEffect(() => {
    if (!isAdmin) {
      return;
    }
    apiFetch(universityUrl)
      .then(setUniversity)
      .catch(() => setError("No se pudo cargar la universidad."));
  }, [isAdmin, universityUrl, attempt]);

  if (!isAdmin) {
    return <Navigate to="/inicio" replace />;
  }

  function retry() {
    setError(null);
    setAttempt((current) => current + 1);
  }

  async function handleSaved(updated) {
    setUniversity(updated);
    setSaved(true);
    // La sesión trae el nombre de la universidad, su configuración, su paleta (que App aplica
    // en seguida) y, si cambió el dominio, el correo.
    setSession(await apiFetch("/api/accounts/session/"));
  }

  return (
    <div className="sga-page">
      {saved && <Notice tone="success">Cambios guardados.</Notice>}
      {error && (
        <Card>
          <ErrorBlock message={error} onRetry={retry} />
        </Card>
      )}
      {university === null && !error && (
        <Card>
          <LoadingRows rows={3} columns={2} label="Cargando universidad…" />
        </Card>
      )}
      {university && (
        <>
          <MetricStrip>
            <Metric label="Estado" value={university.is_active ? "Activa" : "Desactivada"} tone={university.is_active ? "success" : undefined} />
            <Metric
              label="Ayudantes y correctores"
              value={university.uses_support_roles ? "Habilitados" : "Deshabilitados"}
              caption="Configuración de nuevas asignaciones"
            />
            <Metric label="Asistencia mínima" value={`${university.min_attendance ?? 70} %`} caption="Para la auditoría del curso" />
          </MetricStrip>
          <Card title="Resumen" flush>
            <DataTable
              columns={SUMMARY_COLUMNS}
              rows={[
                { id: "name", field: "Nombre", value: university.name },
                { id: "domain", field: "Dominio institucional", value: university.domain },
                { id: "palette", field: "Paleta de colores", value: paletteLabel(university.palette) },
              ]}
              caption={`Datos de ${university.name}`}
            />
          </Card>
          <Card title="Datos de la universidad" meta="Al cambiar el dominio cambia el correo de todos los usuarios.">
            <UniversityForm university={university} onSaved={handleSaved} />
          </Card>
        </>
      )}
    </div>
  );
}
