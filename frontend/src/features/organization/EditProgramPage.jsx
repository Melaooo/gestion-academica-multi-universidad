import { useEffect, useState } from "react";
import { useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, Field, FormError, LoadingRows } from "../../components/ui";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import FormCard from "./FormCard";

// Editar el nombre de una carrera (E1-18).
export default function EditProgramPage() {
  const { id, programId } = useParams();
  const { session } = useOutletContext();
  const navigate = useNavigate();
  const backTo = facultyPath(session, id);
  const programUrl = `/api/organization/programs/${programId}/`;
  const [program, setProgram] = useState(null);
  // Error al cargar la carrera; los del guardado van en `errors`.
  const [loadError, setLoadError] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  usePageTitle(
    "Editar carrera",
    canSeeFaculty(session)
      ? [
          { label: "Inicio", to: "/inicio" },
          { label: "Facultades", to: "/facultades" },
          { label: program ? program.faculty.name : "…", to: backTo },
          { label: "Editar carrera" },
        ]
      : [
          { label: "Inicio", to: "/inicio" },
          { label: "Mi facultad", to: backTo },
          { label: "Editar carrera" },
        ],
  );

  useEffect(() => {
    apiFetch(programUrl)
      .then(setProgram)
      .catch((err) => setLoadError(err.status === 404 ? "La carrera no existe." : "No se pudo cargar la carrera."));
  }, [programUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(programUrl, { method: "PATCH", body: { name: form.get("name") } });
      navigate(backTo, { state: { message: "Carrera editada." } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo editar la carrera." });
      setSending(false);
    }
  }

  return (
    <div className="sga-page">
      {!program && (
        <Card title="Datos de la carrera">
          {loadError ? (
            <FormError>{loadError}</FormError>
          ) : (
            <LoadingRows rows={1} columns={2} label="Cargando la carrera…" />
          )}
        </Card>
      )}
      {program && (
        <FormCard
          title="Datos de la carrera"
          onSubmit={handleSubmit}
          error={errors.detail}
          submitLabel="Guardar cambios"
          sending={sending}
          cancelTo={backTo}
        >
          <Field label="Nombre" id="name" name="name" defaultValue={program.name} required error={errors.name?.join(" ")} />
        </FormCard>
      )}
    </div>
  );
}
