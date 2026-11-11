import { useEffect, useMemo, useState } from "react";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, DataTable, ErrorBlock, FilterChips, LoadingRows, Notice, SearchBar, StatusChip } from "../../components/ui";
import { formatDate } from "./format";

const URL = "/api/grades/records/";

function RecordStatus({ section }) {
  if (!section.record_closed) return <StatusChip tone="success">Abierta</StatusChip>;
  return (
    <span className="sga-grade-stack">
      <StatusChip tone="warning">Cerrada</StatusChip>
      <span className="sga-table__sub">Notas bloqueadas</span>
    </span>
  );
}

const COLUMNS = [
  {
    key: "course",
    label: "Sección",
    render: (section) => (
      <>
        <span className="sga-table__cell-main">
          {section.course.code} · sección {section.number}
        </span>
        <span className="sga-table__sub">{section.course.name}</span>
      </>
    ),
  },
  { key: "program", label: "Carrera", render: (section) => section.program },
  { key: "period", label: "Período", render: (section) => section.period.code },
  {
    key: "professor",
    label: "Profesor",
    render: (section) => section.professor?.full_name ?? <span className="sga-dash">—</span>,
  },
  { key: "grades_deadline", label: "Cierre de notas", render: (section) => formatDate(section.grades_deadline) },
  { key: "record", label: "Acta", render: (section) => <RecordStatus section={section} /> },
];

// Estado del acta de las secciones de la facultad del Admin de Facultad (E7-04). El acta se cierra
// sola al terminar el día de cierre de notas del período (E7-05); aquí solo se consulta.
export default function RecordsPage() {
  const [sections, setSections] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  usePageTitle("Actas", [{ label: "Inicio", to: "/inicio" }, { label: "Actas" }]);

  useEffect(() => {
    apiFetch(URL)
      .then((data) => {
        setSections(data);
        setLoadError(null);
      })
      .catch((err) => setLoadError(err.data?.detail ?? "No se pudieron cargar las actas."));
  }, [attempt]);

  const visible = useMemo(() => {
    if (!sections) return [];
    const q = query.trim().toLowerCase();
    return sections.filter((section) => {
      if (filter === "open" && section.record_closed) return false;
      if (filter === "closed" && !section.record_closed) return false;
      if (!q) return true;
      return [section.course.code, section.course.name, section.program, section.period.code, section.professor?.full_name]
        .some((text) => text?.toLowerCase().includes(q));
    });
  }, [sections, query, filter]);

  if (loadError) {
    return (
      <div className="sga-page">
        <Card>
          <ErrorBlock
            message={loadError}
            onRetry={() => {
              setLoadError(null);
              setAttempt((n) => n + 1);
            }}
          />
        </Card>
      </div>
    );
  }

  if (!sections) {
    return (
      <div className="sga-page">
        <Card>
          <LoadingRows rows={4} columns={6} label="Cargando las actas…" />
        </Card>
      </div>
    );
  }

  const closed = sections.filter((section) => section.record_closed).length;

  return (
    <div className="sga-page">
      <Notice tone="info" title="Las actas se cierran solas.">
        Al terminar el día de cierre de notas del período, las notas y evaluaciones de la sección ya no se pueden cambiar.
      </Notice>
      <SearchBar
        label="Buscar actas"
        placeholder="Buscar por curso, carrera, período o profesor…"
        value={query}
        onChange={setQuery}
      />
      {sections.length > 0 && (
        <FilterChips
          label="Estado del acta"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Todas", count: sections.length },
            { value: "open", label: "Abiertas", count: sections.length - closed },
            { value: "closed", label: "Cerradas", count: closed },
          ]}
        />
      )}
      <Card>
        <DataTable
          columns={COLUMNS}
          rows={visible}
          caption="Estado del acta de cada sección"
          empty={sections.length === 0 ? "Tu facultad todavía no tiene secciones." : "Ninguna sección coincide con la búsqueda."}
        />
      </Card>
    </div>
  );
}
