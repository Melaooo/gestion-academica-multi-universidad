import { useEffect, useMemo, useRef, useState } from "react";

import { usePageTitle } from "../../components/AppShell";
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  ErrorBlock,
  LoadingRows,
  Notice,
  SearchBar,
} from "../../components/ui";
import { formatGrade } from "../grades/gradeEntry";
import { approveFacultyRequest, getFacultyRequests } from "./api";
import { formatDay, gradeLabel } from "./format";
import RejectRequestForm from "./RejectRequestForm";

import "./exceptions.css";

const APPROVE_FAILED = "No se pudo aprobar la solicitud.";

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
// profesor lo pide y por qué. Cada una se aprueba, tras confirmarlo, y la nota oficial toma el valor
// propuesto (E7-09), o se rechaza con un motivo (E7-10); al resolverse, deja de aparecer. La de un
// alumno que ya no está inscrito sigue en la lista, marcada, y se resuelve igual; la de una sección
// desactivada también sigue, marcada, pero no se resuelve mientras la sección siga desactivada. Si
// la API no acepta la resolución porque la solicitud ya fue resuelta (409) o ya no es de la facultad
// (404), se muestra su aviso y la lista se recarga.
export default function PendingExceptionsPage() {
  const [requests, setRequests] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  // La solicitud que se está rechazando, o null si el formulario está cerrado.
  const [selected, setSelected] = useState(null);
  // La solicitud cuya aprobación se está confirmando, o null si el diálogo está cerrado.
  const [approving, setApproving] = useState(null);
  const [approveError, setApproveError] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  // La solicitud cuyo botón «Rechazar» recibe el foco al cancelar, o "card" tras resolver una o si
  // la lista cambió.
  const [focusTarget, setFocusTarget] = useState(null);
  const cardRef = useRef(null);

  usePageTitle("Excepciones", [{ label: "Inicio", to: "/inicio" }, { label: "Excepciones" }]);

  useEffect(() => {
    getFacultyRequests()
      .then((data) => {
        setRequests(data);
        setLoadError(null);
      })
      .catch((err) => setLoadError(err.data?.detail ?? "No se pudieron cargar las solicitudes."));
  }, [attempt]);

  useEffect(() => {
    if (focusTarget === null) return;
    const card = cardRef.current;
    const opener = focusTarget === "card" ? null : card?.querySelector(`[data-reject="${focusTarget}"]`);
    (opener ?? card)?.focus();
    setFocusTarget(null);
  }, [focusTarget]);

  function open(request) {
    setSelected(request);
    setError(null);
    setSuccess(null);
  }

  function cancel() {
    setFocusTarget(selected.id);
    setSelected(null);
  }

  function handleRejected() {
    setRequests(requests.filter((request) => request.id !== selected.id));
    setSuccess(
      `Se rechazó la solicitud para la nota de ${gradeLabel(selected.grade)}. La nota oficial no cambia y el profesor ve el motivo en su sección.`,
    );
    setSelected(null);
    setFocusTarget("card");
  }

  function openApproval(request) {
    setApproving(request);
    setApproveError(null);
    setError(null);
    setSuccess(null);
  }

  async function approve() {
    setSending(true);
    setApproveError(null);
    try {
      await approveFacultyRequest(approving.id);
      setRequests(requests.filter((request) => request.id !== approving.id));
      setSuccess(
        `Se aprobó la solicitud para la nota de ${gradeLabel(approving.grade)}. La nota oficial pasó de ${formatGrade(
          approving.previous_value,
        )} a ${formatGrade(approving.proposed_value)}.`,
      );
      setApproving(null);
      setFocusTarget("card");
    } catch (err) {
      if (err.status === 409 || err.status === 404) {
        await handleConflict(err.data?.detail ?? APPROVE_FAILED);
      } else {
        // El diálogo sigue abierto, con el aviso de la API si lo trae (403: facultad desactivada).
        setApproveError(err.data?.detail ?? APPROVE_FAILED);
      }
    }
    setSending(false);
  }

  async function handleConflict(message) {
    setSelected(null);
    setApproving(null);
    setError(message);
    try {
      setRequests(await getFacultyRequests());
    } catch {
      // Se conserva la lista anterior; el aviso ya explica qué pasó.
    }
    setFocusTarget("card");
  }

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
          <LoadingRows rows={4} columns={7} label="Cargando las solicitudes…" />
        </Card>
      </div>
    );
  }

  const count = requests.length;
  const columns = [
    ...COLUMNS,
    {
      key: "actions",
      label: "",
      align: "right",
      // Una sección desactivada no admite cambios: su solicitud solo se consulta.
      render: (request) =>
        request.section.is_active ? (
          <div className="sga-table__actions">
            <Button
              variant="secondary"
              icon="check"
              disabled={selected !== null}
              aria-label={`Aprobar la solicitud para la nota de ${gradeLabel(request.grade)}`}
              onClick={() => openApproval(request)}
            >
              Aprobar
            </Button>
            <Button
              variant="ghost"
              icon="close"
              data-reject={request.id}
              disabled={selected !== null}
              aria-label={`Rechazar la solicitud para la nota de ${gradeLabel(request.grade)}`}
              onClick={() => open(request)}
            >
              Rechazar
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="sga-page">
      <Notice tone="info" title="La nota oficial no cambia mientras la solicitud está pendiente.">
        Cada solicitud es de un profesor que pide cambiar una nota oficial después del cierre del acta. Si
        la apruebas, la nota toma el valor propuesto; si la rechazas, queda como está y el profesor ve el
        motivo en su sección.
      </Notice>
      {/* Siempre montado: los lectores de pantalla anuncian el resultado de cada resolución. */}
      <div aria-live="polite">
        {error && <Notice tone="danger">{error}</Notice>}
        {success && <Notice tone="success">{success}</Notice>}
      </div>
      {selected && (
        <RejectRequestForm
          key={selected.id}
          request={selected}
          onRejected={handleRejected}
          onConflict={handleConflict}
          onCancel={cancel}
        />
      )}
      <ConfirmDialog
        open={approving !== null}
        title={approving ? `¿Aprobar la solicitud para la nota de ${gradeLabel(approving.grade)}?` : ""}
        description={
          approving
            ? `La nota oficial pasa de ${formatGrade(approving.previous_value)} a ${formatGrade(
                approving.proposed_value,
              )} en ${approving.section.course.code} · sección ${approving.section.number}. El cambio se aplica de inmediato.`
            : ""
        }
        confirmLabel="Sí, aprobar"
        pending={sending}
        error={approveError}
        onConfirm={approve}
        onCancel={() => setApproving(null)}
      />
      <SearchBar
        label="Buscar solicitudes"
        placeholder="Buscar por curso, alumno, evaluación o profesor…"
        value={query}
        onChange={setQuery}
      />
      <Card
        ref={cardRef}
        tabIndex={-1}
        aria-label="Solicitudes pendientes"
        className="sga-exceptions-card"
        flush={visible.length > 0}
        title="Solicitudes pendientes"
        meta={`${count} ${count === 1 ? "solicitud pendiente" : "solicitudes pendientes"}`}
      >
        <DataTable
          columns={columns}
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
