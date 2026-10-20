import { useEffect, useState } from "react";
import { useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Field, PasswordField } from "../../components/ui";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import FormCard from "./FormCard";

// Registro de un Admin de Carrera con su correo y una contraseña inicial (E1-21).
export default function NewProgramAdminPage() {
  const { id, programId } = useParams();
  const { session } = useOutletContext();
  const navigate = useNavigate();
  const programUrl = `/api/organization/programs/${programId}/`;
  const programPath = `/facultades/${id}/carreras/${programId}`;
  const [program, setProgram] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  usePageTitle("Nuevo administrador de carrera", [
    { label: "Inicio", to: "/inicio" },
    ...(canSeeFaculty(session)
      ? [
          { label: "Facultades", to: "/facultades" },
          { label: program ? program.faculty.name : "…", to: facultyPath(session, id) },
        ]
      : [{ label: "Mi facultad", to: facultyPath(session, id) }]),
    { label: program ? program.name : "…", to: programPath },
    { label: "Nuevo administrador" },
  ]);

  useEffect(() => {
    apiFetch(programUrl)
      .then(setProgram)
      .catch((err) => setErrors({ detail: err.status === 404 ? "La carrera no existe." : "No se pudo cargar la carrera." }));
  }, [programUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      const admin = await apiFetch(`${programUrl}admins/`, {
        method: "POST",
        body: { email: form.get("email"), password: form.get("password") },
      });
      navigate(programPath, { state: { message: `Administrador registrado: ${admin.email}.` } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo registrar el administrador." });
      setSending(false);
    }
  }

  return (
    <div className="sga-page">
      <FormCard
        title={`Datos del administrador${program ? ` de ${program.name}` : ""}`}
        onSubmit={handleSubmit}
        error={errors.detail}
        submitLabel="Registrar administrador"
        sending={sending}
        submitDisabled={!program}
        cancelTo={programPath}
      >
        {/* Es el correo de la cuenta nueva: que el navegador no lo rellene con el de quien la registra. */}
        <Field
          label="Correo"
          id="email"
          name="email"
          type="email"
          required
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={errors.email?.join(" ")}
        />
        <PasswordField
          label="Contraseña inicial"
          id="password"
          name="password"
          autoComplete="new-password"
          required
          hint="El administrador inicia sesión con esta contraseña; compártela por un medio seguro."
          error={errors.password?.join(" ")}
        />
      </FormCard>
    </div>
  );
}
