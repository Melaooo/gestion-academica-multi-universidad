import { useEffect, useState } from "react";
import { Link, useLocation, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { isSuperadmin } from "../platform/session";
import OrgTopbar from "./OrgTopbar";
import ProgramAdminsSection from "./ProgramAdminsSection";
import ProgramsSection from "./ProgramsSection";
import "./organization.css";

// Detalle de una facultad (E1-13): sus datos y, a futuro, sus carreras.
export default function FacultyPage() {
  const { id } = useParams();
  const { session } = useOutletContext();
  const location = useLocation();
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
        {location.state?.message && <p role="status">{location.state.message}</p>}
        {!faculty && !error && <p className="org-empty">Cargando…</p>}
        {faculty && (
          <>
            {(session.user.roles.includes("university_admin") || isSuperadmin(session)) && faculty.is_active && (
              <div className="org-toolbar">
                <Link className="org-btn-create" to={`/facultades/${id}/administradores/nuevo`}>
                  Registrar administrador
                </Link>
              </div>
            )}
            <ProgramsSection facultyId={id} facultyName={faculty.name} facultyIsActive={faculty.is_active} />
            <ProgramAdminsSection facultyId={id} />
          </>
        )}
      </div>
    </section>
  );
}
