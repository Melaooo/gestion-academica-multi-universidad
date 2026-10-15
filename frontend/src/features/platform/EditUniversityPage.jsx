import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import UniversityForm from "./UniversityForm";

// Edición de una universidad por el SuperAdmin (E1-05 y E1-09).
export default function EditUniversityPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [university, setUniversity] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch(`/api/institutions/universities/${id}/`)
      .then(setUniversity)
      .catch((err) =>
        setError(err.status === 404 ? "La universidad no existe." : "No se pudo cargar la universidad."),
      );
  }, [id]);

  return (
    <section>
      <h2>Editar universidad</h2>
      {error && <p role="alert">{error}</p>}
      {university === null && !error && <p>Cargando…</p>}
      {university && (
        <UniversityForm
          university={university}
          onSaved={() => navigate("/superadmin/universidades")}
          cancelTo="/superadmin/universidades"
        />
      )}
    </section>
  );
}
