import { useEffect, useMemo, useState } from "react";

import { usePageTitle } from "../../components/AppShell";
import { Card, DataTable, ErrorBlock, LoadingRows, Notice, SearchBar } from "../../components/ui";
import { formatGrade } from "../grades/gradeEntry";
import { getFacultyRequests } from "./api";
import { formatDay } from "./format";

import "./exceptions.css";

const COLUMNS = [
  {
    key: "section",
    label: "Sección",
    render: ({ section }) => (
      <span className="sga-exceptions-stack">
        <span className="sga-table__cell-main">
          {section.course.code} · sección {section.number}
        </span>
        <span className="sga-table__sub">
          {section.course.name} · período {section.period.code}
        </span>
        {!section.is_active && (
          <span className="sga-table__sub">Sección desactivada: no se puede resolver mientras lo esté</span>
        )}
      </span>
    ),
  },
  {
    key: "student",
    label: "Alumno",
    header: true,
    render: ({ grade: { student }, enrollment_active: enrolled }) => (
      <span className="sga-exceptions-stack">
        <span className="sga-table__cell-main">{student.full_name}</span>
        <span className="sga-table__sub">{student.email}</span>
        {!enrolled && <span className="sga-table__sub">Ya no está inscrito</span>}
      </span>
    ),
  },
  { key: "evaluation", label: "Evaluación", render: (request) => request.grade.evaluation.name },
  {
    key: "change",
    label: "Cambio",
    render: (request) => (
      <span className="sga-num">
        {formatGrade(request.previous_value)}
        <span aria-hidden="true"> → </span>
        <span className="sga-sr-only"> a </span>
        {formatGrade(request.proposed_value)}
      </span>
    ),
  },
  {
    key: "requested_by",
    label: "Profesor",
    render: (request) => (
      <span className="sga-exceptions-stack">
        <span>{request.requested_by.full_name}</span>
        <span className="sga-table__sub">Pedida el {formatDay(request.requested_at)}</span>
      </span>
    ),
  },
  {
    key: "justification",
    label: "Justificación",
    render: (request) => <span className="sga-exceptions-text">{request.justification}</span>,
  },
];

// Solicitudes de excepción pendientes de las secciones de la facultad del Admin de Facultad (E7-08),
// de la más antigua a la más nueva: de qué sección y alumno son, el cambio de nota que se pide, qué
// profesor lo pide y por qué. Una solicitud resuelta deja de aparecer. La de un alumno que ya no
// está inscrito y la de una sección desactivada siguen en la lista, marcadas; la segunda no se
// resuelve mientras la sección siga desactivada. Aquí solo se consultan.
export default function PendingExceptionsPage() {
  const [requests, setRequests] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  usePageTitle("Excepciones", [{ label: "Inicio", to: "/inicio" }, { label: "Excepciones" }]);

  useEffect(() => {
    getFacultyRequests()
      .then((data) => {
        setRequests(data);
        setLoadError(null);
      })
      .catch((err) => setLoadError(err.data?.detail ?? "No se pudieron cargar las solicitudes."));
  }, [attempt]);

  const visible = useMemo(() => {
    if (!requests) return [];
    const q = query.trim().toLowerCase();
    if (!q) return requests;
    return requests.filter(({ section, grade, requested_by: professor }) =>
      [
        section.course.code,
        section.course.name,
        section.period.code,
        grade.student.full_name,
        grade.student.email,
        grade.evaluation.name,
        professor.full_name,
      ].some((text) => text?.toLowerCase().includes(q)),
    );
  }, [requests, query]);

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

  if (!requests) {
    return (
      <div className="sga-page">
        <Card>
          <LoadingRows rows={4} columns={6} label="Cargando las solicitudes…" />
        </Card>
      </div>
    );
  }

  const count = requests.length;

  return (
    <div className="sga-page">
      <Notice tone="info" title="La nota oficial no cambia mientras la solicitud está pendiente.">
        Cada solicitud es de un profesor que pide cambiar una nota oficial después del cierre del acta.
      </Notice>
      <SearchBar
        label="Buscar solicitudes"
        placeholder="Buscar por curso, alumno, evaluación o profesor…"
        value={query}
        onChange={setQuery}
      />
      <Card
        flush={visible.length > 0}
        title="Solicitudes pendientes"
        meta={`${count} ${count === 1 ? "solicitud pendiente" : "solicitudes pendientes"}`}
      >
        <DataTable
          columns={COLUMNS}
          rows={visible}
          caption="Solicitudes de excepción pendientes de la facultad"
          empty={
            count === 0
              ? "Tu facultad no tiene solicitudes de excepción pendientes."
              : "Ninguna solicitud coincide con la búsqueda."
          }
        />
      </Card>
    </div>
  );
}
