import { useState } from "react";
import { useLocation, useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Field } from "../../components/ui";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import FormCard from "./FormCard";

const PROGRAMS_URL = "/api/organization/programs/";

// Crear una carrera dentro de una facultad (E1-16). El nombre de la facultad llega
// por el estado de la navegación, no se vuelve a pedir: /api/organization/faculties/
// no incluye al Admin de Facultad, que sí puede crear una carrera en la suya.
export default function NewProgramPage() {
  const { id } = useParams();
  const { session } = useOutletContext();
  const location = useLocation();
  const navigate = useNavigate();
  const backTo = facultyPath(session, id);
  const facultyName = location.state?.facultyName;
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  usePageTitle(
    "Nueva carrera",
    canSeeFaculty(session)
      ? [
          { label: "Inicio", to: "/inicio" },
          { label: "Facultades", to: "/facultades" },
          { label: facultyName ?? "…", to: backTo },
          { label: "Nueva carrera" },
        ]
      : [
          { label: "Inicio", to: "/inicio" },
          { label: "Mi facultad", to: backTo },
          { label: "Nueva carrera" },
        ],
  );

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(PROGRAMS_URL, { method: "POST", body: { name: form.get("name"), faculty: id } });
      navigate(backTo, { state: { message: `Carrera creada: ${form.get("name")}.` } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo crear la carrera." });
      setSending(false);
    }
  }

  return (
    <div className="sga-page">
      <FormCard
        title={`Datos de la carrera${facultyName ? ` de ${facultyName}` : ""}`}
        onSubmit={handleSubmit}
        error={errors.detail}
        submitLabel="Crear carrera"
        sending={sending}
        cancelTo={backTo}
      >
        <Field
          label="Nombre"
          id="name"
          name="name"
          placeholder="Ej.: Ingeniería Civil"
          required
          error={errors.name?.join(" ")}
        />
      </FormCard>
    </div>
  );
}
