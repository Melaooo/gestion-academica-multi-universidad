import { useEffect, useState } from "react";
import { useLocation, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, ErrorBlock, LoadingRows } from "../../components/ui";
import { isSuperadmin } from "../platform/session";
import FacultyOverview from "./FacultyOverview";

// Detalle de una facultad (E1-13): sus datos, sus carreras y sus administradores de carrera.
export default function FacultyPage() {
  const { id } = useParams();
  const { session } = useOutletContext();
  const location = useLocation();
  const facultyUrl = `/api/organization/faculties/${id}/`;
  const [faculty, setFaculty] = useState(null);
  // Error de carga: { message, retryable }. Una facultad inexistente no se arregla reintentando.
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    apiFetch(facultyUrl)
      .then(setFaculty)
      .catch((err) =>
        setError(
          err.status === 404
            ? { message: "La facultad no existe.", retryable: false }
            : { message: "No se pudo cargar la facultad.", retryable: true },
        ),
      );
  }, [facultyUrl, attempt]);

  function retry() {
    setError(null);
    setAttempt((n) => n + 1);
  }

  usePageTitle(faculty ? faculty.name : "Facultad", [
    { label: "Inicio", to: "/inicio" },
    { label: "Facultades", to: "/facultades" },
    { label: faculty ? faculty.name : "…" },
  ]);

  const canManage = session.user.roles.includes("university_admin") || isSuperadmin(session);

  return (
    <div className="sga-page">
      {error && (
        <Card>
          <ErrorBlock message={error.message} onRetry={error.retryable ? retry : undefined} />
        </Card>
      )}
      {!faculty && !error && (
        <Card>
          <LoadingRows rows={3} columns={2} label="Cargando la facultad…" />
        </Card>
      )}
      {faculty && (
        <FacultyOverview
          faculty={faculty}
          message={location.state?.message}
          actions={
            canManage &&
            faculty.is_active && (
              <>
                <Button variant="secondary" to={`/facultades/${id}/editar`}>
                  Editar
                </Button>
                <Button to={`/facultades/${id}/administradores/nuevo`}>Registrar administrador</Button>
              </>
            )
          }
        />
      )}
    </div>
  );
}
