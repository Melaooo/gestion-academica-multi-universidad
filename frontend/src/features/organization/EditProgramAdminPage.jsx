import { useEffect, useState } from "react";
import { useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, Field, FormError, LoadingRows, Select } from "../../components/ui";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import FormCard from "./FormCard";

// Editar el correo y la carrera de un Admin de Carrera (E1-23).
export default function EditProgramAdminPage() {
  const { id, adminId } = useParams();
  const { session } = useOutletContext();
  const navigate = useNavigate();
  const backTo = facultyPath(session, id);
  const adminUrl = `/api/organization/program-admins/${adminId}/`;
  const [admin, setAdmin] = useState(null);
  // Las carreras activas de la facultad del administrador, para cambiar su asignación.
  const [programs, setPrograms] = useState([]);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  usePageTitle("Editar administrador de carrera", [
    { label: "Inicio", to: "/inicio" },
    canSeeFaculty(session) ? { label: "Facultades", to: "/facultades" } : { label: "Mi facultad", to: backTo },
    { label: "Editar administrador" },
  ]);

  useEffect(() => {
    apiFetch(adminUrl)
      .then(async (found) => {
        setAdmin(found);
        const list = await apiFetch(`/api/organization/programs/?faculty=${found.program.faculty.id}`);
        setPrograms(list.filter((program) => program.is_active || program.id === found.program.id));
      })
      .catch((err) =>
        setErrors({ detail: err.status === 404 ? "El administrador no existe." : "No se pudo cargar el administrador." }),
      );
  }, [adminUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(adminUrl, {
        method: "PATCH",
        body: { email: form.get("email"), program: Number(form.get("program")) },
      });
      navigate(backTo, { state: { message: "Administrador editado." } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo editar el administrador." });
      setSending(false);
    }
  }

  return (
    <div className="sga-page">
      {!admin && (
        <Card title="Datos del administrador">
          {errors.detail ? (
            <FormError>{errors.detail}</FormError>
          ) : (
            <LoadingRows rows={1} columns={2} label="Cargando el administrador…" />
          )}
        </Card>
      )}
      {admin && (
        <FormCard
          title="Datos del administrador"
          onSubmit={handleSubmit}
          error={errors.detail}
          submitLabel="Guardar cambios"
          sending={sending}
          cancelTo={backTo}
        >
          <Field
            label="Correo"
            id="email"
            name="email"
            type="email"
            defaultValue={admin.email}
            required
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            error={errors.email?.join(" ")}
          />
          <Select
            label="Carrera"
            id="program"
            name="program"
            defaultValue={admin.program.id}
            options={programs.map((program) => ({ value: program.id, label: program.name }))}
            error={errors.program?.join(" ")}
          />
        </FormCard>
      )}
    </div>
  );
}
