import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, Field, FormError, LoadingRows } from "../../components/ui";
import FormCard from "./FormCard";

// Editar el nombre de una facultad de la propia universidad (E1-14).
export default function EditFacultyPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const facultyUrl = `/api/organization/faculties/${id}/`;
  const [faculty, setFaculty] = useState(null);
  // Error al cargar la facultad; los del guardado van en `errors`.
  const [loadError, setLoadError] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  usePageTitle("Editar facultad", [
    { label: "Inicio", to: "/inicio" },
    { label: "Facultades", to: "/facultades" },
    ...(faculty ? [{ label: faculty.name, to: `/facultades/${faculty.id}` }] : []),
    { label: "Editar" },
  ]);

  useEffect(() => {
    apiFetch(facultyUrl)
      .then(setFaculty)
      .catch((err) => setLoadError(err.status === 404 ? "La facultad no existe." : "No se pudo cargar la facultad."));
  }, [facultyUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(facultyUrl, { method: "PATCH", body: { name: form.get("name") } });
      navigate("/facultades");
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo editar la facultad." });
      setSending(false);
    }
  }

  return (
    <div className="sga-page">
      {!faculty && (
        <Card title="Datos de la facultad">
          {loadError ? (
            <FormError>{loadError}</FormError>
          ) : (
            <LoadingRows rows={1} columns={2} label="Cargando la facultad…" />
          )}
        </Card>
      )}
      {faculty && (
        <FormCard
          title="Datos de la facultad"
          onSubmit={handleSubmit}
          error={errors.detail}
          submitLabel="Guardar cambios"
          sending={sending}
          cancelTo="/facultades"
        >
          <Field label="Nombre" id="name" name="name" defaultValue={faculty.name} required error={errors.name?.join(" ")} />
        </FormCard>
      )}
    </div>
  );
}
