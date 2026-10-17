import { useEffect, useState } from "react";
import { Link, useLocation, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

// Detalle de una carrera (E1-17), con el registro de su administrador (E1-21).
export default function ProgramPage() {
  const { id, programId } = useParams();
  const { session } = useOutletContext();
  const location = useLocation();
  const backTo = facultyPath(session, id);
  const programUrl = `/api/organization/programs/${programId}/`;
  const [program, setProgram] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch(programUrl)
      .then(setProgram)
      .catch((err) => setError(err.status === 404 ? "La carrera no existe." : "No se pudo cargar la carrera."));
  }, [programUrl]);

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={
          canSeeFaculty(session)
            ? [
                { label: "Inicio", to: "/inicio" },
                { label: "Facultad", to: "/facultades" },
                { label: program ? program.faculty.name : "…", to: backTo },
                { label: program ? program.name : "…" },
              ]
            : [
                { label: "Inicio", to: "/inicio" },
                { label: "Mi facultad", to: backTo },
                { label: program ? program.name : "…" },
              ]
        }
        title={program ? program.name : "Carrera"}
      />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {location.state?.message && <p role="status">{location.state.message}</p>}
        {!program && !error && <p className="org-empty">Cargando…</p>}
        {program?.is_active && program.faculty.is_active && (
          <div className="org-toolbar">
            <Link className="org-btn-create" to={`/facultades/${id}/carreras/${programId}/administradores/nuevo`}>
              Registrar administrador
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
