import { useEffect, useState } from "react";
import { useLocation, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, ErrorBlock, LoadingRows, Notice, StatusChip } from "../../components/ui";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import SummaryCard from "./SummaryCard";

function activeChip(isActive) {
  return <StatusChip tone={isActive ? "success" : "neutral"}>{isActive ? "Activa" : "Desactivada"}</StatusChip>;
}

// Detalle de una carrera (E1-17), con el registro de su administrador (E1-21).
export default function ProgramPage() {
  const { id, programId } = useParams();
  const { session } = useOutletContext();
  const location = useLocation();
  const backTo = facultyPath(session, id);
  const programUrl = `/api/organization/programs/${programId}/`;
  const [program, setProgram] = useState(null);
  // Error de carga: { message, retryable }. Una carrera inexistente no se arregla reintentando.
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    apiFetch(programUrl)
      .then(setProgram)
      .catch((err) =>
        setError(
          err.status === 404
            ? { message: "La carrera no existe.", retryable: false }
            : { message: "No se pudo cargar la carrera.", retryable: true },
        ),
      );
  }, [programUrl, attempt]);

  function retry() {
    setError(null);
    setAttempt((n) => n + 1);
  }

  usePageTitle(
    program ? program.name : "Carrera",
    canSeeFaculty(session)
      ? [
          { label: "Inicio", to: "/inicio" },
          { label: "Facultades", to: "/facultades" },
          { label: program ? program.faculty.name : "…", to: backTo },
          { label: program ? program.name : "…" },
        ]
      : [
          { label: "Inicio", to: "/inicio" },
          { label: "Mi facultad", to: backTo },
          { label: program ? program.name : "…" },
        ],
  );

  const canRegister = program?.is_active && program.faculty.is_active;

  return (
    <div className="sga-page">
      {error && (
        <Card>
          <ErrorBlock message={error.message} onRetry={error.retryable ? retry : undefined} />
        </Card>
      )}
      {location.state?.message && <Notice tone="success">{location.state.message}</Notice>}
      {!program && !error && (
        <Card>
          <LoadingRows rows={3} columns={2} label="Cargando la carrera…" />
        </Card>
      )}
      {program && !canRegister && (
        <Notice tone="warning" title={program.is_active ? "Facultad desactivada" : "Carrera desactivada"}>
          No se pueden registrar administradores hasta reactivarla.
        </Notice>
      )}
      {program && (
        <SummaryCard
          title={program.name}
          meta="Resumen de la carrera"
          actions={
            canRegister && (
              <Button to={`/facultades/${id}/carreras/${programId}/administradores/nuevo`}>Registrar administrador</Button>
            )
          }
          rows={[
            { field: "Nombre", value: program.name },
            { field: "Facultad", value: program.faculty.name },
            { field: "Estado de la carrera", value: activeChip(program.is_active) },
            { field: "Estado de la facultad", value: activeChip(program.faculty.is_active) },
          ]}
        />
      )}
    </div>
  );
}
