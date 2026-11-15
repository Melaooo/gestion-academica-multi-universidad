import { useEffect, useMemo, useState } from "react";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, ErrorBlock, LoadingRows, SearchBar } from "../../components/ui";

const URL = "/api/grades/records/";

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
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
  {
    key: "changes",
    label: "Cambios de notas",
    align: "right",
    render: (section) => <span className="sga-num">{section.changes_count}</span>,
  },
  {
    key: "actions",
    label: "Acciones",
    align: "right",
    render: (section) => (
      <Button
        variant="ghost"
        to={`/auditoria/${section.id}`}
        aria-label={`Revisar ${section.course.code} sección ${section.number}, período ${section.period.code}`}
      >
        Revisar
      </Button>
    ),
  },
];

// Auditoría del Admin de Facultad: las secciones de su facultad con su acta y cuántas notas oficiales
// se modificaron, para entrar a la revisión de cada una (E7-03), con su historial (E7-02).
export default function AuditPage() {
  const [sections, setSections] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  usePageTitle("Auditoría", [{ label: "Inicio", to: "/inicio" }, { label: "Auditoría" }]);

  useEffect(() => {
    apiFetch(URL)
      .then((data) => {
        setSections(data);
        setLoadError(null);
      })
      .catch((err) => setLoadError(err.data?.detail ?? "No se pudieron cargar las secciones."));
  }, [attempt]);

  const visible = useMemo(() => {
    if (!sections) return [];
    const q = query.trim().toLowerCase();
    if (!q) return sections;
    return sections.filter((section) =>
      [section.course.code, section.course.name, section.program, section.period.code, section.professor?.full_name].some(
        (text) => text?.toLowerCase().includes(q),
      ),
    );
  }, [sections, query]);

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
          <LoadingRows rows={4} columns={6} label="Cargando las secciones…" />
        </Card>
      </div>
    );
  }

  const changed = sections.filter((section) => section.changes_count > 0).length;

  return (
    <div className="sga-page">
      <SearchBar
        label="Buscar secciones"
        placeholder="Buscar por curso, carrera, período o profesor…"
        value={query}
        onChange={setQuery}
      />
      <Card title="Historial de cambios de notas" meta={`${plural(changed, "sección", "secciones")} con notas modificadas`}>
        <DataTable
          columns={COLUMNS}
          rows={visible}
          caption="Secciones de la facultad y sus cambios de notas"
          empty={sections.length === 0 ? "Tu facultad todavía no tiene secciones." : "Ninguna sección coincide con la búsqueda."}
        />
      </Card>
    </div>
  );
}
