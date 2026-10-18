import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import PeriodForm, { periodBody } from "./PeriodForm";

// Editar las fechas y la configuración de un período académico (E2-03).
// La universidad no se cambia: el período queda en la que fue creado.
export default function EditPeriodPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const periodUrl = `/api/academics/periods/${id}/`;
  const [period, setPeriod] = useState(null);
  // Errores de la API: uno por campo, non_field_errors (período repetido) o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch(periodUrl)
      .then(setPeriod)
      .catch((err) =>
        setErrors({ detail: err.status === 404 ? "El período académico no existe." : "No se pudo cargar el período." }),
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
    }
  }

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Períodos académicos", to: "/periodos" },
          ...(period ? [{ label: period.code }] : []),
          { label: "Editar" },
        ]}
        title="Editar período académico"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        {errors.non_field_errors && <p className="org-error">{errors.non_field_errors.join(" ")}</p>}
        {!period && !errors.detail && <p className="org-empty">Cargando…</p>}
        {period && !period.is_active && (
          <p className="org-error">El período académico está desactivado; primero hay que reactivarlo para editarlo.</p>
        )}
        {period && (
          <PeriodForm
            period={period}
            errors={errors}
            sending={sending}
            disabled={!period.is_active}
            submitLabel="Guardar"
            onSubmit={handleSubmit}
          />
        )}
      </div>
    </section>
  );
}
