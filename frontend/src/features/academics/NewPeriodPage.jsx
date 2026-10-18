import { useEffect, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import PeriodForm, { FieldError, periodBody } from "./PeriodForm";

const PERIODS_URL = "/api/academics/periods/";
const UNIVERSITIES_URL = "/api/institutions/universities/";

// Crear un período académico (E2-01). El Admin de Universidad siempre crea en la suya;
// el SuperAdmin, que no tiene universidad propia, debe elegir en cuál.
export default function NewPeriodPage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const navigate = useNavigate();
  const [universities, setUniversities] = useState(null);
  // Errores de la API: uno por campo, non_field_errors (período repetido) o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!isSuperadmin) {
      return;
    }
    apiFetch(UNIVERSITIES_URL)
      .then((data) => setUniversities(data.filter((u) => u.is_active)))
      .catch(() => setErrors({ detail: "No se pudieron cargar las universidades." }));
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
    }
  }

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Períodos académicos", to: "/periodos" },
          { label: "Nuevo" },
        ]}
        title="Crear período académico"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        {errors.non_field_errors && <p className="org-error">{errors.non_field_errors.join(" ")}</p>}
        <PeriodForm errors={errors} sending={sending} submitLabel="Crear" onSubmit={handleSubmit}>
          {isSuperadmin && (
            <div className="org-field">
              <label htmlFor="university">Universidad</label>
              <select className="org-input" id="university" name="university" required defaultValue="">
                <option value="" disabled>
                  Selecciona una universidad
                </option>
                {universities?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <FieldError messages={errors.university} />
        </PeriodForm>
      </div>
    </section>
  );
}
