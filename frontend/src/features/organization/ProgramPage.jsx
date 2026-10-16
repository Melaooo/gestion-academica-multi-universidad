import { useEffect, useState } from "react";
import { useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

// Detalle de una carrera (E1-17).
export default function ProgramPage() {
  const { id, programId } = useParams();
  const { session } = useOutletContext();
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
        {!program && !error && <p className="org-empty">Cargando…</p>}
      </div>
    </section>
  );
}
