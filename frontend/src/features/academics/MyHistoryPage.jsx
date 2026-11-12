import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, DataTable, EmptyState, ErrorBlock, LoadingRows } from "../../components/ui";

import "./academics.css";

const MY_HISTORY_URL = "/api/academics/my-history/";

const COLUMNS = [
  { key: "course", label: "Curso", render: (section) => <span className="sga-table__cell-main">{section.course.code} · {section.course.name}</span> },
  { key: "number", label: "Sección", align: "right", render: (section) => <span className="sga-num">{section.number}</span> },
];

// El motivo del error según la respuesta: sin permiso (403) o sin poder llegar al servidor.
function errorMessage(error) {
  if (error.status === 403) return "No tienes acceso al historial académico.";
  if (error.status === undefined) return "No se pudo conectar. Comprueba tu conexión e intenta nuevamente.";
  return "No se pudo cargar tu historial académico.";
}

// Historial académico (E9-01): las secciones que el Alumno cursó, agrupadas por período, del más
// reciente al más antiguo. La API entrega solo las de períodos con el acta cerrada y solo las suyas.
export default function MyHistoryPage() {
  const [periods, setPeriods] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  usePageTitle("Historial académico", [{ label: "Inicio", to: "/inicio" }, { label: "Historial académico" }]);

  useEffect(() => {
    apiFetch(MY_HISTORY_URL)
      .then((data) => {
        setPeriods(data);
        setError(null);
      })
      .catch((failure) => setError(errorMessage(failure)));
  }, [attempt]);

  return (
    <div className="sga-page">
      {error && (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {periods === null && !error && (
        <Card>
          <LoadingRows rows={3} columns={2} />
        </Card>
      )}
      {periods?.length === 0 && <EmptyState>No cuenta con cursos anteriores.</EmptyState>}
      {periods?.map(({ period, sections }) => (
        <Card key={period.id} title={`Período ${period.code}`}>
          <DataTable columns={COLUMNS} rows={sections} caption={`Secciones cursadas en ${period.code}`} />
        </Card>
      ))}
    </div>
  );
}
