import { useEffect, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Field, Select } from "../../components/ui";
import FormCard from "./FormCard";

const FACULTIES_URL = "/api/organization/faculties/";
const UNIVERSITIES_URL = "/api/institutions/universities/";

// Crear una facultad (E1-12). El Admin de Universidad siempre crea en la suya; el
// SuperAdmin, que no tiene universidad propia, debe elegir en cuál.
export default function NewFacultyPage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const navigate = useNavigate();
  const [universities, setUniversities] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  usePageTitle("Nueva facultad", [
    { label: "Inicio", to: "/inicio" },
    { label: "Facultades", to: "/facultades" },
    { label: "Nueva facultad" },
  ]);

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
      const body = { name: form.get("name") };
      if (isSuperadmin) {
        body.university = form.get("university");
      }
      await apiFetch(FACULTIES_URL, { method: "POST", body });
      navigate("/facultades");
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo crear la facultad." });
      setSending(false);
    }
  }

  return (
    <div className="sga-page">
      <FormCard
        title="Datos de la facultad"
        onSubmit={handleSubmit}
        error={errors.detail}
        submitLabel="Crear facultad"
        sending={sending}
        cancelTo="/facultades"
      >
        {isSuperadmin && (
          <Select
            label="Universidad"
            id="university"
            name="university"
            required
            defaultValue=""
            placeholder="Selecciona una universidad"
            options={(universities ?? []).map((u) => ({ value: u.id, label: u.name }))}
            error={errors.university?.join(" ")}
          />
        )}
        <Field
          label="Nombre"
          id="name"
          name="name"
          placeholder="Ej.: Facultad de Ingeniería"
          required
          error={errors.name?.join(" ")}
        />
      </FormCard>
    </div>
  );
}
