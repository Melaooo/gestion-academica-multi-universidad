import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, ErrorBlock, LoadingRows, StatusChip } from "../../components/ui";
import TeachingStaffSection from "../academics/TeachingStaffSection";
import SummaryCard from "./SummaryCard";

// La carrera del Admin de Carrera (E1-21): la única a la que tiene acceso.
export default function MyProgramPage() {
  const [program, setProgram] = useState(null);
  // Error de carga: { message, retryable }. Un 403 (no administra ninguna carrera, o está
  // desactivada) no se arregla reintentando; un fallo de red o del servidor, quizás sí.
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    apiFetch("/api/organization/my-program/")
      .then(setProgram)
      .catch((err) =>
        setError({
          message: err.data?.detail ?? "No se pudo cargar tu carrera.",
          retryable: err.status !== 403 && err.status !== 404,
        }),
      );
  }, [attempt]);

  function retry() {
    setError(null);
    setAttempt((n) => n + 1);
  }

  usePageTitle(program ? program.name : "Mi carrera", [{ label: "Inicio", to: "/inicio" }, { label: "Mi carrera" }]);

  return (
    <div className="sga-page">
      {error && (
        <Card>
          <ErrorBlock message={error.message} onRetry={error.retryable ? retry : undefined} />
        </Card>
      )}
      {!program && !error && (
        <Card>
          <LoadingRows rows={3} columns={2} label="Cargando tu carrera…" />
        </Card>
      )}
      {program && (
        <SummaryCard
          title={program.name}
          meta="Resumen de la carrera"
          rows={[
            { field: "Nombre", value: program.name },
            { field: "Facultad", value: program.faculty.name },
            {
              field: "Estado",
              value: (
                <StatusChip tone={program.is_active ? "success" : "neutral"}>
                  {program.is_active ? "Activa" : "Desactivada"}
                </StatusChip>
              ),
            },
          ]}
        />
      )}
      {program && <TeachingStaffSection />}
    </div>
  );
}
