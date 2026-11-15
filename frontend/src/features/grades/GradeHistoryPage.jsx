import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, ErrorBlock, LoadingRows, Notice, PageActions, SearchBar, StatusChip } from "../../components/ui";
import { formatGrade } from "./gradeEntry";

const DATE_TIME = new Intl.DateTimeFormat("es-CL", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const COLUMNS = [
  {
    key: "changed_at",
    label: "Fecha",
    render: (change) => <span className="sga-num">{DATE_TIME.format(new Date(change.changed_at))}</span>,
  },
  {
    key: "student",
    label: "Alumno",
    render: (change) => (
      <>
        <span className="sga-table__cell-main">
          {change.student.full_name}
          {/* Se desinscribió después del cambio: el registro se conserva, marcado. */}
          {!change.enrolled && (
            <>
              {" "}
              <StatusChip tone="neutral">Retirado</StatusChip>
            </>
          )}
        </span>
        <span className="sga-table__sub">{change.evaluation.name}</span>
      </>
    ),
  },
  {
    key: "values",
    label: "Cambio",
    render: (change) => (
      <span className="sga-num">
        {formatGrade(change.previous_value)} → {formatGrade(change.new_value)}
      </span>
    ),
  },
  { key: "changed_by", label: "Modificada por", render: (change) => change.changed_by.full_name },
  { key: "reason", label: "Motivo", render: (change) => change.reason },
];

// Historial de modificaciones de las notas oficiales de una sección (E7-02), en orden cronológico:
// el valor anterior y el nuevo, quién lo cambió, cuándo y el motivo. El registro no se puede editar
// ni borrar (E7-01). Una sección de otra facultad responde 404.
export default function GradeHistoryPage() {
  const { sectionId } = useParams();
  const url = `/api/grades/records/${sectionId}/changes/`;
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  usePageTitle("Historial de cambios", [
    { label: "Inicio", to: "/inicio" },
    { label: "Auditoría", to: "/auditoria" },
    { label: "Historial" },
  ]);

  useEffect(() => {
    apiFetch(url)
      .then((loaded) => {
        setData(loaded);
        setLoadError(null);
      })
      .catch((err) =>
        setLoadError({ notFound: err.status === 404, message: err.data?.detail ?? "La sección no existe." }),
      );
  }, [url, attempt]);

  const visible = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    if (!q) return data.changes;
    return data.changes.filter((change) =>
      [change.student.full_name, change.student.email, change.evaluation.name].some((text) => text.toLowerCase().includes(q)),
    );
  }, [data, query]);

  const back = (
    <PageActions>
      <Button variant="secondary" size="lg" icon="arrow-left" to="/auditoria">
        Volver a auditoría
      </Button>
    </PageActions>
  );

  if (loadError) {
    return (
      <div className="sga-page">
        {loadError.notFound ? (
          <Notice tone="danger">{loadError.message}</Notice>
        ) : (
          <Card>
            <ErrorBlock
              message="No se pudo cargar el historial."
              onRetry={() => {
                setLoadError(null);
                setAttempt((n) => n + 1);
              }}
            />
          </Card>
        )}
        {back}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Historial de cambios">
          <LoadingRows rows={4} columns={5} />
        </Card>
      </div>
    );
  }

  const { section, changes } = data;

  return (
    <div className="sga-page">
      <Notice tone="info" title="El historial no se puede editar ni borrar." />
      {changes.length > 0 && (
        <SearchBar label="Buscar cambios" placeholder="Buscar por alumno o evaluación…" value={query} onChange={setQuery} />
      )}
      <Card
        title={`${section.course.code} · sección ${section.number}`}
        meta={`${section.course.name} · período ${section.period.code} · ${changes.length} ${
          changes.length === 1 ? "cambio" : "cambios"
        }`}
      >
        <DataTable
          columns={COLUMNS}
          rows={visible}
          caption="Cambios de notas en orden cronológico"
          empty={changes.length === 0 ? "Ninguna nota oficial de esta sección se ha modificado." : "Ningún cambio coincide con la búsqueda."}
        />
      </Card>
      {back}
    </div>
  );
}
