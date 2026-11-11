import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, EmptyState, ErrorBlock, LoadingRows, Notice, PageActions } from "../../components/ui";
import useConfirmation from "../academics/useConfirmation";
import EvaluationForm from "./EvaluationForm";
import { formatDate, formatPercent } from "./format";
import ReadOnlyNotice, { isEditable } from "./ReadOnlyNotice";
import WeightsEditor from "./WeightsEditor";

import "./grades.css";

function Dash({ label }) {
  return (
    <span className="sga-dash">
      — <span className="sga-sr-only">{label}</span>
    </span>
  );
}

// Evaluaciones de una sección del Profesor (E6-01 a E6-05): la tabla con su fecha y su
// ponderación, el formulario para crear una o editar la elegida, y el editor de ponderaciones
// de todas a la vez. Arriba, si las ponderaciones guardadas suman 100 %. Una sección
// desactivada se consulta, pero no admite cambios (la API responde 409), así que no se ofrecen.
// Si la sección no es suya, la API responde 404 y se avisa que no existe.
export default function SectionEvaluationsPage() {
  const { sectionId } = useParams();
  const url = `/api/grades/my-sections/${sectionId}/evaluations/`;
  const [data, setData] = useState(null);
  // { notFound } si la carga falla: una sección que no existe no se reintenta.
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(null);
  // Cambia tras crear: el formulario se monta de nuevo, vacío y con el foco en el nombre.
  const [created, setCreated] = useState(0);
  const [focusForm, setFocusForm] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [confirmation, ask] = useConfirmation();
  const editOpenerRef = useRef(null);
  const tableRef = useRef(null);

  usePageTitle("Evaluaciones de la sección", [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis secciones", to: "/mis-secciones" },
    { label: "Evaluaciones" },
  ]);

  useEffect(() => {
    apiFetch(url)
      .then((loaded) => {
        setData(loaded);
        setLoadError(null);
      })
      .catch((err) => setLoadError({ notFound: err.status === 404 }));
  }, [url, attempt]);

  async function reload() {
    setData(await apiFetch(url));
  }

  // Al cerrar la edición, el foco vuelve al «Editar» de la fila, que sigue en la tabla.
  function closeEditing() {
    setEditing(null);
    setFocusForm(false);
    const opener = editOpenerRef.current;
    if (opener && document.contains(opener)) opener.focus();
  }

  async function handleSaved(evaluation) {
    setError(null);
    setSuccess(null);
    try {
      await reload();
      if (editing) {
        setSuccess(`Se guardó la evaluación «${evaluation.name}».`);
        closeEditing();
      } else {
        setSuccess(`Se creó la evaluación «${evaluation.name}».`);
        setCreated((n) => n + 1);
        setFocusForm(true);
      }
    } catch {
      setError("La evaluación se guardó, pero no se pudo recargar la lista.");
    }
  }

  function handleEdit(evaluation, event) {
    editOpenerRef.current = event.currentTarget;
    setSuccess(null);
    setEditing(evaluation);
    setFocusForm(true);
  }

  async function remove(evaluation) {
    setRemoving(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`${url}${evaluation.id}/`, { method: "DELETE" });
      await reload();
      if (editing?.id === evaluation.id) {
        setEditing(null);
        setFocusForm(false);
      }
      setSuccess(`Se eliminó la evaluación «${evaluation.name}».`);
      // La fila desaparece: el foco pasa a la tabla.
      tableRef.current?.focus();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo eliminar la evaluación.");
    }
    setRemoving(false);
  }

  function handleRemove(evaluation) {
    const weighted = evaluation.weight !== null;
    ask({
      title: `Eliminar «${evaluation.name}»`,
      description: `¿Eliminar la evaluación «${evaluation.name}» de la sección? Esta acción no se puede deshacer.${
        weighted ? " Como tiene ponderación, tendrás que ajustar las demás para que vuelvan a sumar 100 %." : ""
      }`,
      confirmLabel: "Eliminar evaluación",
      onConfirm: () => remove(evaluation),
    });
  }

  function handleWeightsSaved(structure) {
    setError(null);
    setData(structure);
    setSuccess("Se guardaron las ponderaciones.");
  }

  if (loadError) {
    return (
      <div className="sga-page">
        {loadError.notFound ? (
          <Notice tone="danger">La sección no existe.</Notice>
        ) : (
          <ErrorBlock
            message="No se pudieron cargar las evaluaciones."
            onRetry={() => {
              setLoadError(null);
              setAttempt((n) => n + 1);
            }}
          />
        )}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Evaluaciones">
          <LoadingRows rows={3} columns={3} />
        </Card>
      </div>
    );
  }

  const { section, evaluations, weights } = data;
  const active = isEditable(section);
  const count = evaluations.length;

  const columns = [
    { key: "name", label: "Nombre", render: (evaluation) => <span className="sga-table__cell-main">{evaluation.name}</span> },
    {
      key: "date",
      label: "Fecha",
      render: (evaluation) =>
        evaluation.date ? <span className="sga-num">{formatDate(evaluation.date)}</span> : <Dash label="sin fecha" />,
    },
    {
      key: "weight",
      label: "Ponderación",
      align: "right",
      render: (evaluation) =>
        evaluation.weight === null ? (
          <Dash label="no entra al promedio" />
        ) : (
          <span className="sga-num">{formatPercent(evaluation.weight)}</span>
        ),
    },
  ];
  // Las notas se consultan también en una sección desactivada; editar y eliminar, no.
  columns.push({
    key: "actions",
    label: "",
    align: "right",
    render: (evaluation) => (
      <div className="sga-table__actions">
        <Button
          variant="ghost"
          to={`/mis-secciones/${sectionId}/evaluaciones/${evaluation.id}/notas`}
          aria-label={`${active ? "Ingresar notas" : "Ver notas"} de ${evaluation.name}`}
        >
          {active ? "Ingresar notas" : "Ver notas"}
        </Button>
        {active && (
          <>
            <Button
              variant="ghost"
              icon="edit"
              aria-label={`Editar ${evaluation.name}`}
              onClick={(event) => handleEdit(evaluation, event)}
            >
              Editar
            </Button>
            <Button
              variant="ghost"
              icon="trash"
              disabled={removing}
              aria-label={`Eliminar ${evaluation.name}`}
              onClick={() => handleRemove(evaluation)}
            >
              Eliminar
            </Button>
          </>
        )}
      </div>
    ),
  });

  return (
    <div className="sga-page">
      <ReadOnlyNotice section={section}>
        Puedes consultar sus evaluaciones, pero no crearlas, editarlas, eliminarlas ni cambiar sus ponderaciones.
      </ReadOnlyNotice>
      {error && <Notice tone="danger">{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}
      {count > 0 &&
        (weights.valid ? (
          <Notice tone="success" title={`Ponderaciones válidas: ${formatPercent(weights.total)}`} />
        ) : (
          <Notice tone="warning" title={`Suman ${formatPercent(weights.total)}: deben sumar 100 %`}>
            Mientras no sumen 100 %, la sección no tiene promedio.
          </Notice>
        ))}
      <Card
        ref={tableRef}
        tabIndex={-1}
        aria-label="Evaluaciones"
        className="sga-grades-table"
        flush={count > 0}
        title={`${section.course.code} · sección ${section.number}`}
        meta={`${section.course.name} · período ${section.period.code} · ${count} ${count === 1 ? "evaluación" : "evaluaciones"}`}
        actions={
          <>
            <Button variant="ghost" to={`/mis-secciones/${sectionId}/libro-de-notas`}>
              Libro de notas
            </Button>
            <Button variant="secondary" to={`/mis-secciones/${sectionId}/notas-pendientes`}>
              Notas pendientes
            </Button>
          </>
        }
      >
        {count === 0 ? (
          <EmptyState>Esta sección todavía no tiene evaluaciones.</EmptyState>
        ) : (
          <DataTable columns={columns} rows={evaluations} caption="Evaluaciones" />
        )}
      </Card>
      {active && (
        <EvaluationForm
          key={editing ? `editar-${editing.id}` : `nueva-${created}`}
          url={url}
          evaluation={editing}
          focusOnMount={focusForm}
          onSaved={handleSaved}
          onCancel={closeEditing}
        />
      )}
      {active && count > 0 && (
        <WeightsEditor
          key={evaluations.map((evaluation) => evaluation.id).join("-")}
          url={`/api/grades/my-sections/${sectionId}/weights/`}
          evaluations={evaluations}
          onSaved={handleWeightsSaved}
        />
      )}
      <PageActions>
        <Button variant="secondary" size="lg" icon="arrow-left" to="/mis-secciones">
          Volver a mis secciones
        </Button>
      </PageActions>
      {confirmation}
    </div>
  );
}
