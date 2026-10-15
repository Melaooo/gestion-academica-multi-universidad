import { useEffect, useState } from "react";
import { Link, Navigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import UniversityForm from "./UniversityForm";

// Datos y configuración de la universidad, para su Admin de Universidad (E1-05 y E1-09).
export default function MyUniversityPage() {
  const { session, setSession } = useOutletContext();
  const isAdmin = session.user.roles.includes("university_admin");
  const universityUrl = `/api/institutions/universities/${session.user.university.id}/`;
  const [university, setUniversity] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!isAdmin) {
      return;
    }
    apiFetch(universityUrl)
      .then(setUniversity)
      .catch(() => setError("No se pudo cargar la universidad."));
  }, [isAdmin, universityUrl]);

  if (!isAdmin) {
    return <Navigate to="/inicio" replace />;
  }

  async function handleSaved(updated) {
    setUniversity(updated);
    setSaved(true);
    // La sesión trae el nombre de la universidad, su configuración y, si cambió el dominio, el correo.
    setSession(await apiFetch("/api/accounts/session/"));
  }

  return (
    <section>
      <p>
        <Link to="/inicio">Volver al inicio</Link>
      </p>
      <h2>Mi universidad</h2>
      {error && <p role="alert">{error}</p>}
      {saved && <p role="status">Cambios guardados.</p>}
      {university === null && !error && <p>Cargando…</p>}
      {university && <UniversityForm university={university} onSaved={handleSaved} />}
    </section>
  );
}
