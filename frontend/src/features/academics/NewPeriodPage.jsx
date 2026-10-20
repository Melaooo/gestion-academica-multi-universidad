import { useEffect, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Notice, Select } from "../../components/ui";
import { useErrorFocus } from "./focus";
import PeriodForm, { fieldError, periodBody } from "./PeriodForm";

const PERIODS_URL = "/api/academics/periods/";
const UNIVERSITIES_URL = "/api/institutions/universities/";

// Crear un período académico (E2-01). El Admin de Universidad siempre crea en la suya;
// el SuperAdmin, que no tiene universidad propia, debe elegir en cuál.
export default function NewPeriodPage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const navigate = useNavigate();
  const [universities, setUniversities] = useState(null);
  // Si no se pudieron cargar las universidades; va arriba, aparte de los errores del envío.
  const [loadError, setLoadError] = useState(null);
  // Errores de la API: uno por campo, non_field_errors (período repetido) o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const { formRef, errorRef, focusError } = useErrorFocus();

  usePageTitle("Crear período académico", [
    { label: "Inicio", to: isSuperadmin ? "/superadmin" : "/inicio" },
    { label: "Períodos académicos", to: "/periodos" },
    { label: "Nuevo" },
  ]);

  useEffect(() => {
    if (!isSuperadmin) {
      return;
    }
    apiFetch(UNIVERSITIES_URL)
      .then((data) => setUniversities(data.filter((u) => u.is_active)))
      .catch(() => setLoadError("No se pudieron cargar las universidades."));
  }, [isSuperadmin]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      const body = periodBody(form);
      if (isSuperadmin) {
        body.university = form.get("university");
      }
      await apiFetch(PERIODS_URL, { method: "POST", body });
      navigate("/periodos");
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo crear el período." });
      setSending(false);
      focusError();
    }
  }

  return (
    <div className="sga-page">
      {loadError && <Notice tone="danger">{loadError}</Notice>}
      <PeriodForm
        errors={errors}
        sending={sending}
        submitLabel="Crear"
        onSubmit={handleSubmit}
        formRef={formRef}
        errorRef={errorRef}
      >
        {isSuperadmin && (
          <Select
            id="university"
            name="university"
            label="Universidad"
            required
            defaultValue=""
            error={fieldError(errors, "university")}
          >
            <option value="" disabled>
              Selecciona una universidad
            </option>
            {universities?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        )}
      </PeriodForm>
    </div>
  );
}
