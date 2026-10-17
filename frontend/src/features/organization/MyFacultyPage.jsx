import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "./OrgTopbar";
import ProgramAdminsSection from "./ProgramAdminsSection";
import ProgramsSection from "./ProgramsSection";
import "./organization.css";

// La facultad del Admin de Facultad (E1-20): la única a la que tiene acceso.
export default function MyFacultyPage() {
  const location = useLocation();
  const [faculty, setFaculty] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch("/api/organization/my-faculty/")
      .then(setFaculty)
      .catch((err) => setError(err.data?.detail ?? "No se pudo cargar tu facultad."));
  }, []);

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Mi facultad" }]}
        title={faculty ? faculty.name : "Mi facultad"}
      />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {location.state?.message && <p role="status">{location.state.message}</p>}
        {!faculty && !error && <p className="org-empty">Cargando…</p>}
        {faculty && (
          <>
            <ProgramsSection facultyId={faculty.id} facultyName={faculty.name} facultyIsActive={faculty.is_active} />
            <ProgramAdminsSection facultyId={faculty.id} />
          </>
        )}
      </div>
    </section>
  );
}
