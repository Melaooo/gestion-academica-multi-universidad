import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

// Detalle de una facultad (E1-13): sus datos y, a futuro, sus carreras.
export default function FacultyPage() {
  const { id } = useParams();
  const facultyUrl = `/api/organization/faculties/${id}/`;
  const [faculty, setFaculty] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch(facultyUrl)
      .then(setFaculty)
      .catch((err) => setError(err.status === 404 ? "La facultad no existe." : "No se pudo cargar la facultad."));
  }, [facultyUrl]);

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Facultad", to: "/facultades" },
          { label: faculty ? faculty.name : "…" },
        ]}
        title={faculty ? faculty.name : "Facultad"}
      />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {!faculty && !error && <p className="org-empty">Cargando…</p>}
        {faculty && (
          <>
            <h3 className="org-section-title">Carreras</h3>
            <p className="org-empty">Todavía no hay carreras registradas en esta facultad.</p>
          </>
        )}
      </div>
    </section>
  );
}
