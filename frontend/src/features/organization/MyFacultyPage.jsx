import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, ErrorBlock, LoadingRows } from "../../components/ui";
import FacultyOverview from "./FacultyOverview";

// La facultad del Admin de Facultad (E1-20): la única a la que tiene acceso.
export default function MyFacultyPage() {
  const location = useLocation();
  const [faculty, setFaculty] = useState(null);
  // Error de carga: { message, retryable }. Un 403 (no administra ninguna facultad, o está
  // desactivada) no se arregla reintentando; un fallo de red o del servidor, quizás sí.
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    apiFetch("/api/organization/my-faculty/")
      .then(setFaculty)
      .catch((err) =>
        setError({
          message: err.data?.detail ?? "No se pudo cargar tu facultad.",
          retryable: err.status !== 403 && err.status !== 404,
        }),
      );
  }, [attempt]);

  function retry() {
    setError(null);
    setAttempt((n) => n + 1);
  }

  usePageTitle(faculty ? faculty.name : "Mi facultad", [{ label: "Inicio", to: "/inicio" }, { label: "Mi facultad" }]);

  return (
    <div className="sga-page">
      {error && (
        <Card>
          <ErrorBlock message={error.message} onRetry={error.retryable ? retry : undefined} />
        </Card>
      )}
      {!faculty && !error && (
        <Card>
          <LoadingRows rows={3} columns={2} label="Cargando tu facultad…" />
        </Card>
      )}
      {faculty && <FacultyOverview faculty={faculty} message={location.state?.message} />}
    </div>
  );
}
