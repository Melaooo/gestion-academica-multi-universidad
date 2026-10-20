import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Field, PasswordField } from "../../components/ui";
import FormCard from "./FormCard";

// Registro de un Admin de Facultad con su correo y una contraseña inicial (E1-20).
export default function NewFacultyAdminPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const facultyUrl = `/api/organization/faculties/${id}/`;
  const facultyPath = `/facultades/${id}`;
  const [faculty, setFaculty] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  usePageTitle("Nuevo administrador de facultad", [
    { label: "Inicio", to: "/inicio" },
    { label: "Facultades", to: "/facultades" },
    { label: faculty ? faculty.name : "…", to: facultyPath },
    { label: "Nuevo administrador" },
  ]);

  useEffect(() => {
    apiFetch(facultyUrl)
      .then(setFaculty)
      .catch((err) => setErrors({ detail: err.status === 404 ? "La facultad no existe." : "No se pudo cargar la facultad." }));
  }, [facultyUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      const admin = await apiFetch(`${facultyUrl}admins/`, {
        method: "POST",
        body: { email: form.get("email"), password: form.get("password") },
      });
      navigate(facultyPath, { state: { message: `Administrador registrado: ${admin.email}.` } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo registrar el administrador." });
      setSending(false);
    }
  }

  return (
    <div className="sga-page">
      <FormCard
        title={`Datos del administrador${faculty ? ` de ${faculty.name}` : ""}`}
        onSubmit={handleSubmit}
        error={errors.detail}
        submitLabel="Registrar administrador"
        sending={sending}
        submitDisabled={!faculty}
        cancelTo={facultyPath}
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
