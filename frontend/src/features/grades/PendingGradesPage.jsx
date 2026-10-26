import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, EmptyState, ErrorBlock, LoadingRows, Notice, PageActions } from "../../components/ui";
import useConfirmation from "../academics/useConfirmation";
import { formatGrade } from "./gradeEntry";

import "./gradeEntry.css";

const DATE_TIME = new Intl.DateTimeFormat("es-CL", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

// «Control 1 de Ana Pérez»: los botones se repiten en cada fila, así su nombre dice de cuál son.
function gradeLabel(grade) {
  return `${grade.evaluation.name} de ${grade.student.full_name}`;
}

// Notas pendientes de validación de una sección del Profesor (E6-09): las que ingresaron sus
// ayudantes y correctores, para aprobarlas (E6-10: pasan a ser oficiales) o rechazarlas
// (E6-11, con confirmación: no se publican y quien la ingresó puede volver a ingresarla). La fila
// revisada sale de la lista y el foco pasa a la siguiente. Si otra revisión se adelantó (409),
// se muestra el aviso de la API y la lista se recarga.
export default function PendingGradesPage() {
  const { sectionId } = useParams();
  const url = `/api/grades/my-sections/${sectionId}/pending-grades/`;
  const evaluationsPath = `/mis-secciones/${sectionId}/evaluaciones`;
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  // La nota cuyo «Aprobar» recibe el foco tras revisar otra, o "card" si la lista quedó vacía.
  const [focusTarget, setFocusTarget] = useState(null);
  const [confirmation, ask] = useConfirmation();
  const cardRef = useRef(null);

  usePageTitle("Notas pendientes", [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis secciones", to: "/mis-secciones" },
    { label: "Evaluaciones", to: evaluationsPath },
    { label: "Notas pendientes" },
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

  useEffect(() => {
    if (focusTarget === null) return;
    const card = cardRef.current;
    const next = focusTarget === "card" ? null : card?.querySelector(`[data-approve="${focusTarget}"]`);
    (next ?? card)?.focus();
    setFocusTarget(null);
  }, [focusTarget]);

  async function review(grade, action) {
    setBusy(grade.id);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`${url}${grade.id}/${action}/`, { method: "POST" });
      const pending = data.pending;
      const index = pending.findIndex((item) => item.id === grade.id);
      const rest = pending.filter((item) => item.id !== grade.id);
      setData({ ...data, pending: rest });
      // La siguiente fila o, si era la última, la anterior.
      const next = rest[index] ?? rest[index - 1];
      setFocusTarget(next ? next.id : "card");
      setSuccess(
        action === "approve"
          ? `Se aprobó la nota de ${gradeLabel(grade)}: ya es oficial.`
          : `Se rechazó la nota de ${gradeLabel(grade)}: no se publica y quien la ingresó puede volver a ingresarla.`,
      );
    } catch (err) {
      setError(err.data?.detail ?? (action === "approve" ? "No se pudo aprobar la nota." : "No se pudo rechazar la nota."));
      // Ya la revisó otra persona, ya no existe o la sección se desactivó: la lista cambió.
      if (err.status === 409 || err.status === 404) {
        try {
          setData(await apiFetch(url));
        } catch {
          // Se conserva la lista anterior; el aviso ya explica qué pasó.
        }
        setFocusTarget("card");
      }
    }
    setBusy(null);
  }

  function handleReject(grade) {
    ask({
      title: `Rechazar la nota de ${gradeLabel(grade)}`,
      description: `¿Rechazar el ${formatGrade(grade.value)} que ingresó ${grade.entered_by.full_name}? No se publica ni entra al promedio; quien la ingresó la verá rechazada y podrá ingresarla de nuevo.`,
      confirmLabel: "Rechazar nota",
      onConfirm: () => review(grade, "reject"),
    });
  }

  const back = (
    <PageActions>
      <Button variant="secondary" size="lg" icon="arrow-left" to={evaluationsPath}>
        Volver a evaluaciones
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
            message="No se pudieron cargar las notas pendientes."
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
        <Card title="Notas pendientes">
          <LoadingRows rows={3} columns={5} />
        </Card>
      </div>
    );
  }

  const { section, pending } = data;
  const active = section.is_active;
  const count = pending.length;

  const columns = [
    { key: "evaluation", label: "Evaluación", render: (grade) => grade.evaluation.name },
    {
      key: "student",
      label: "Alumno",
      header: true,
      render: ({ student }) => (
        <span className="sga-grade-stack">
          <span className="sga-table__cell-main">{student.full_name}</span>
          <span className="sga-table__sub">{student.email}</span>
        </span>
      ),
    },
    { key: "value", label: "Nota", align: "right", render: (grade) => <span className="sga-num">{formatGrade(grade.value)}</span> },
    { key: "entered_by", label: "Ingresada por", render: (grade) => grade.entered_by.full_name },
    {
      key: "updated_at",
      label: "Fecha",
      render: (grade) => <span className="sga-num">{DATE_TIME.format(new Date(grade.updated_at))}</span>,
    },
  ];
  if (active) {
    columns.push({
      key: "actions",
      label: "",
      align: "right",
      render: (grade) => (
        <div className="sga-table__actions">
          <Button
            variant="secondary"
            icon="check"
            data-approve={grade.id}
            pending={busy === grade.id}
            disabled={busy !== null}
            aria-label={`Aprobar la nota de ${gradeLabel(grade)}`}
            onClick={() => review(grade, "approve")}
          >
            Aprobar
          </Button>
          <Button
            variant="ghost"
            icon="close"
            disabled={busy !== null}
            aria-label={`Rechazar la nota de ${gradeLabel(grade)}`}
            onClick={() => handleReject(grade)}
          >
            Rechazar
          </Button>
        </div>
      ),
    });
  }

  return (
    <div className="sga-page">
      {!active && (
        <Notice tone="warning" title="La sección está desactivada.">
          Puedes consultar sus notas pendientes, pero no aprobarlas ni rechazarlas.
        </Notice>
      )}
      {/* Siempre montado: los lectores de pantalla anuncian el resultado de cada revisión. */}
      <div aria-live="polite">
        {error && <Notice tone="danger">{error}</Notice>}
        {success && <Notice tone="success">{success}</Notice>}
      </div>
      <Card
        ref={cardRef}
        tabIndex={-1}
        aria-label="Notas pendientes"
        className="sga-grade-card"
        flush={count > 0}
        title={`${section.course.code} · sección ${section.number}`}
        meta={`${section.course.name} · período ${section.period.code} · ${count} ${
          count === 1 ? "nota pendiente" : "notas pendientes"
        }`}
      >
        {count === 0 ? (
          <EmptyState>No hay notas pendientes de validación.</EmptyState>
        ) : (
          <DataTable columns={columns} rows={pending} caption="Notas pendientes de validación" />
        )}
      </Card>
      {back}
      {confirmation}
    </div>
  );
}
