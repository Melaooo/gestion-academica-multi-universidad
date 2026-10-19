import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";
import TeachingStaffSection from "../academics/TeachingStaffSection";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

// La carrera del Admin de Carrera (E1-21): la única a la que tiene acceso.
export default function MyProgramPage() {
  const [program, setProgram] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch("/api/organization/my-program/")
      .then(setProgram)
      .catch((err) => setError(err.data?.detail ?? "No se pudo cargar tu carrera."));
  }, []);

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Mi carrera" }]}
        title={program ? program.name : "Mi carrera"}
      />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {!program && !error && <p className="org-empty">Cargando…</p>}
        {program && <p>Facultad: {program.faculty.name}</p>}
        {program && <TeachingStaffSection />}
      </div>
    </section>
  );
}
