import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, DataTable, EmptyState, ErrorBlock, LoadingRows, Select, StatusChip } from "../../components/ui";
import { formatPercent } from "../grades/format";
import { formatAverage, isPartial } from "../grades/gradeFormat";

import "./academics.css";

const MY_HISTORY_URL = "/api/academics/my-history/";

const COLUMNS = [
  { key: "course", label: "Curso", render: (section) => <span className="sga-table__cell-main">{section.course.code} · {section.course.name}</span> },
  { key: "number", label: "Sección", align: "right", render: (section) => <span className="sga-num">{section.number}</span> },
  {
    key: "final",
    label: "Nota final",
    align: "right",
    // Sin nota (null) no hay resultado que mostrar: ni aprobado ni reprobado.
    render: (section) =>
      section.final_average === null ? (
        <StatusChip tone="neutral">Sin nota final</StatusChip>
      ) : (
        <>
          <span className="sga-num">{formatAverage(section.final_average)}</span>
          {/* Falta una evaluación: la nota es el promedio de las rendidas, y se dice. */}
          {isPartial(section.evaluated_weight) && (
            <StatusChip tone="warning">Parcial · {formatPercent(section.evaluated_weight)} evaluado</StatusChip>
          )}
        </>
      ),
  },
  {
    key: "result",
    label: "Resultado",
    render: (section) =>
      section.passed === null ? (
        <span className="sga-dash">—</span>
      ) : (
        <StatusChip tone={section.passed ? "success" : "danger"}>{section.passed ? "Aprobado" : "Reprobado"}</StatusChip>
      ),
  },
  {
    key: "material",
    label: "Material",
    // El material de la sección anterior (E9-04 y E9-05): la misma pantalla de Material, abierta desde el historial.
    render: (section) => (
      <Link className="sga-link" to={`/mi-historial/${section.id}/material`}>
        Ver material
      </Link>
    ),
  },
];

// El motivo del error según la respuesta: sin permiso (403) o sin poder llegar al servidor.
function errorMessage(error) {
  if (error.status === 403) return "No tienes acceso al historial académico.";
  if (error.status === undefined) return "No se pudo conectar. Comprueba tu conexión e intenta nuevamente.";
  return "No se pudo cargar tu historial académico.";
}

// Historial académico (E9-01): las secciones que el Alumno cursó, agrupadas por período, del más
// reciente al más antiguo. La API entrega solo las de períodos con el acta cerrada y solo las suyas.
// El filtro por período (E9-03) solo esconde períodos de esa misma respuesta: no pide nada más.
export default function MyHistoryPage() {
  const [periods, setPeriods] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState("");

  usePageTitle("Historial académico", [{ label: "Inicio", to: "/inicio" }, { label: "Historial académico" }]);

  useEffect(() => {
    apiFetch(MY_HISTORY_URL)
      .then((data) => {
        setPeriods(data);
        setError(null);
      })
      .catch((failure) => setError(errorMessage(failure)));
  }, [attempt]);

  // "" es «Todos los períodos». Con un solo período no hay nada que elegir, así que no se ofrece.
  const visible = selected ? periods?.filter(({ period }) => String(period.id) === selected) : periods;

  return (
    <div className="sga-page">
      {periods?.length > 1 && (
        <Card>
          <Select
            label="Período"
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            options={[
              { value: "", label: "Todos los períodos" },
              ...periods.map(({ period }) => ({ value: String(period.id), label: period.code })),
            ]}
          />
        </Card>
      )}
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
          <LoadingRows rows={3} columns={5} />
        </Card>
      )}
      {periods?.length === 0 && <EmptyState>No cuenta con cursos anteriores.</EmptyState>}
      {visible?.map(({ period, sections }) => (
        <Card key={period.id} title={`Período ${period.code}`}>
          <DataTable columns={COLUMNS} rows={sections} caption={`Secciones cursadas en ${period.code}`} />
        </Card>
      ))}
    </div>
  );
}
