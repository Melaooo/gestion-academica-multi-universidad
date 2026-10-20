import { useEffect, useState } from "react";
import { useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, LoadingRows, Notice } from "../../components/ui";
import { useErrorFocus } from "./focus";
import PeriodForm, { periodBody } from "./PeriodForm";

// Editar las fechas y la configuración de un período académico (E2-03).
// La universidad no se cambia: el período queda en la que fue creado.
export default function EditPeriodPage() {
  const { id } = useParams();
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const navigate = useNavigate();
  const periodUrl = `/api/academics/periods/${id}/`;
  const [period, setPeriod] = useState(null);
  // Si el período no se pudo cargar no hay formulario: el aviso va solo.
  const [loadError, setLoadError] = useState(null);
  // Errores de la API: uno por campo, non_field_errors (período repetido) o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const { formRef, errorRef, focusError } = useErrorFocus();

  usePageTitle("Editar período académico", [
    { label: "Inicio", to: isSuperadmin ? "/superadmin" : "/inicio" },
    { label: "Períodos académicos", to: "/periodos" },
    ...(period ? [{ label: period.code }] : []),
    { label: "Editar" },
  ]);

  useEffect(() => {
    apiFetch(periodUrl)
      .then(setPeriod)
      .catch((err) =>
        setLoadError(err.status === 404 ? "El período académico no existe." : "No se pudo cargar el período."),
      );
  }, [periodUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(periodUrl, { method: "PATCH", body: periodBody(form) });
      navigate("/periodos");
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo editar el período." });
      setSending(false);
      focusError();
    }
  }

  return (
    <div className="sga-page">
      {loadError && <Notice tone="danger">{loadError}</Notice>}
      {!period && !loadError && (
        <Card title="Datos del período">
          <LoadingRows rows={3} columns={2} />
        </Card>
      )}
      {period && !period.is_active && (
        <Notice tone="warning">
          El período académico está desactivado; primero hay que reactivarlo para editarlo.
        </Notice>
      )}
      {period && (
        <PeriodForm
          period={period}
          errors={errors}
          sending={sending}
          disabled={!period.is_active}
          submitLabel="Guardar"
          onSubmit={handleSubmit}
          formRef={formRef}
          errorRef={errorRef}
        />
      )}
    </div>
  );
}
