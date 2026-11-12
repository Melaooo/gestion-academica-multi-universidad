import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorBlock,
  LoadingRows,
  Notice,
  PageActions,
  StatusChip,
} from "../../components/ui";
import { formatGrade } from "../grades/gradeEntry";
import { getSectionGrades, getSectionRequests } from "./api";
import ExceptionRequestForm from "./ExceptionRequestForm";
import ExceptionRequestsCard from "./ExceptionRequestsCard";
import { gradeLabel } from "./format";

import "./exceptions.css";

// Las notas oficiales de la sección y sus solicitudes de excepción, que se piden juntas.
async function loadSection(sectionId) {
  const [sheet, requests] = await Promise.all([getSectionGrades(sectionId), getSectionRequests(sectionId)]);
  return { ...sheet, requests };
}

// Excepciones de una sección del Profesor (E7-06 y E7-07): sus notas oficiales, para pedir que el
// Admin de Facultad autorice cambiar una, con la nota propuesta y una justificación, y debajo las
// solicitudes ya enviadas con su estado. Solo se pide con el acta cerrada (E7-05): con el acta
// abierta las notas se cambian en «Evaluaciones», y la página lo avisa sin ofrecer pedir. Mientras la
// solicitud está pendiente la nota oficial no cambia: la fila la muestra pendiente y ya no ofrece
// pedir otra. Si la API rechaza la solicitud por el estado del acta o de la nota (409) o porque la
// sección ya no es del profesor (404), se muestra su aviso y la página se recarga.
export default function SectionExceptionsPage() {
  const { sectionId } = useParams();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  // La nota para la que se está pidiendo una excepción, o null si el formulario está cerrado.
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  // La nota cuyo botón recibe el foco al cancelar, o "card" tras enviar o si la lista cambió.
  const [focusTarget, setFocusTarget] = useState(null);
  const cardRef = useRef(null);

  usePageTitle("Excepciones", [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis secciones", to: "/mis-secciones" },
    { label: "Excepciones" },
  ]);

  useEffect(() => {
    loadSection(sectionId)
      .then((loaded) => {
        setData(loaded);
        setLoadError(null);
      })
      .catch((err) =>
        setLoadError({ notFound: err.status === 404, message: err.data?.detail ?? "La sección no existe." }),
      );
  }, [sectionId, attempt]);

  useEffect(() => {
    if (focusTarget === null) return;
    const card = cardRef.current;
    const opener = focusTarget === "card" ? null : card?.querySelector(`[data-request="${focusTarget}"]`);
    (opener ?? card)?.focus();
    setFocusTarget(null);
  }, [focusTarget]);

  function open(grade) {
    setSelected(grade);
    setError(null);
    setSuccess(null);
  }

  function cancel() {
    setFocusTarget(selected.id);
    setSelected(null);
  }

  function handleSaved(exceptionRequest) {
    const pending = { id: exceptionRequest.id, proposed_value: exceptionRequest.proposed_value };
    setData({
      ...data,
      grades: data.grades.map((grade) => (grade.id === selected.id ? { ...grade, pending_request: pending } : grade)),
      requests: [exceptionRequest, ...data.requests],
    });
    setSuccess(
      `Se envió la solicitud para la nota de ${gradeLabel(selected)}. Queda pendiente para el Admin de Facultad y la nota oficial no cambia mientras tanto.`,
    );
    setSelected(null);
    setFocusTarget("card");
  }

  async function handleConflict(message) {
    setSelected(null);
    setError(message);
    try {
      setData(await loadSection(sectionId));
    } catch {
      // Se conserva la lista anterior; el aviso ya explica qué pasó.
    }
    setFocusTarget("card");
  }

  const back = (
    <PageActions>
      <Button variant="secondary" size="lg" icon="arrow-left" to="/mis-secciones">
        Volver a mis secciones
      </Button>
    </PageActions>
  );

  if (loadError) {
    return (
      <div className="sga-page">
        {loadError.notFound ? (
          <Notice tone="danger">{loadError.message}</Notice>
        ) : (
          <ErrorBlock
            message="No se pudieron cargar las notas y las solicitudes de la sección."
            onRetry={() => {
              setLoadError(null);
              setAttempt((n) => n + 1);
            }}
          />
        )}
        {back}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Notas oficiales">
          <LoadingRows rows={3} columns={4} />
        </Card>
      </div>
    );
  }

  const { section, scale, grades } = data;
  // Se pide una excepción en una sección activa y con el acta cerrada; si no, solo se consulta.
  const canRequest = section.is_active && section.record_closed;
  const count = grades.length;

  const columns = [
    { key: "evaluation", label: "Evaluación", render: (grade) => grade.evaluation.name },
    {
      key: "student",
      label: "Alumno",
      header: true,
      render: ({ student }) => (
        <span className="sga-exceptions-stack">
          <span className="sga-table__cell-main">{student.full_name}</span>
          <span className="sga-table__sub">{student.email}</span>
        </span>
      ),
    },
    {
      key: "value",
      label: "Nota oficial",
      align: "right",
      render: (grade) => <span className="sga-num">{formatGrade(grade.value)}</span>,
    },
    {
      key: "request",
      label: "Solicitud",
      render: ({ pending_request: pending }) =>
        pending ? (
          <span className="sga-exceptions-stack">
            <StatusChip tone="warning">Pendiente</StatusChip>
            <span className="sga-table__sub">Propone {formatGrade(pending.proposed_value)}</span>
          </span>
        ) : (
          <span className="sga-dash">—</span>
        ),
    },
  ];
  if (canRequest) {
    columns.push({
      key: "actions",
      label: "",
      align: "right",
      render: (grade) =>
        grade.pending_request ? null : (
          <div className="sga-table__actions">
            <Button
              variant="secondary"
              data-request={grade.id}
              disabled={selected !== null}
              aria-label={`Pedir una excepción para la nota de ${gradeLabel(grade)}`}
              onClick={() => open(grade)}
            >
              Pedir excepción
            </Button>
          </div>
        ),
    });
  }

  return (
    <div className="sga-page">
      {!section.is_active ? (
        <Notice tone="warning" title="La sección está desactivada.">
          Puedes consultar sus notas oficiales y sus solicitudes, pero no pedir excepciones.
        </Notice>
      ) : (
        !section.record_closed && (
          <Notice tone="info" title="El acta de la sección está abierta.">
            Mientras esté abierta, las notas se cambian en «Evaluaciones». La excepción se pide cuando el
            acta se cierra, al pasar la fecha de cierre de notas del período.
          </Notice>
        )
      )}
      {/* Siempre montado: los lectores de pantalla anuncian el resultado de cada solicitud. */}
      <div aria-live="polite">
        {error && <Notice tone="danger">{error}</Notice>}
        {success && <Notice tone="success">{success}</Notice>}
      </div>
      {selected && (
        <ExceptionRequestForm
          key={selected.id}
          sectionId={sectionId}
          grade={selected}
          scale={scale}
          onSaved={handleSaved}
          onConflict={handleConflict}
          onCancel={cancel}
        />
      )}
      <Card
        ref={cardRef}
        tabIndex={-1}
        aria-label="Notas oficiales"
        className="sga-exceptions-card"
        flush={count > 0}
        title={`${section.course.code} · sección ${section.number}`}
        meta={`${section.course.name} · período ${section.period.code} · ${count} ${
          count === 1 ? "nota oficial" : "notas oficiales"
        }`}
      >
        {count === 0 ? (
          <EmptyState>La sección todavía no tiene notas oficiales.</EmptyState>
        ) : (
          <DataTable columns={columns} rows={grades} caption="Notas oficiales de la sección" />
        )}
      </Card>
      <ExceptionRequestsCard requests={data.requests} />
      {back}
    </div>
  );
}
