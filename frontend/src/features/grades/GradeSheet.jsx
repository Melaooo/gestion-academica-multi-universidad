import { useId, useState } from "react";

import { Button, Card, DataTable, EmptyState, FormError, PageActions } from "../../components/ui";
import { useErrorFocus } from "../academics/focus";
import { apiMessages } from "./format";
import { collectGrades, formatGrade, gradeErrors, scaleMessage } from "./gradeEntry";

import "./gradeEntry.css";

const NO_ERRORS = { byEnrollment: {}, general: [] };
const REASON_REQUIRED = "Escribe el motivo: esta nota ya era oficial.";

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

// Hoja de notas de una evaluación: una fila por alumno con su estado y un campo de nota
// (E6-06 del Profesor y E6-08 del Ayudante o Corrector). `rows`: [{ enrollment, student,
// initial, locked, status }]: `initial` es la nota que el campo trae escrita (string de la API o
// null) y `locked` deshabilita el campo. Al guardar valida la escala y envía solo las notas
// nuevas o cambiadas; `onSave(grades)` hace el PUT y, si la API rechaza, lanza su error, que se
// muestra junto al alumno (los 400 vienen por índice de la lista enviada) o arriba del botón.
// La pantalla la monta de nuevo (con `key`) tras guardar, así parte de lo guardado. Con `askReason`,
// las filas con `official` tienen un campo de motivo, obligatorio si su nota cambia de valor: va en
// esa nota como `reason` y queda en su historial (E7-01).
export default function GradeSheet({ title, meta, caption, rows, scale, readOnly = false, askReason = false, empty, hint, cardRef, onSave }) {
  const [draft, setDraft] = useState(() =>
    Object.fromEntries(rows.map((row) => [row.enrollment, row.initial ? formatGrade(row.initial) : ""])),
  );
  const [reasons, setReasons] = useState({});
  const [errors, setErrors] = useState(NO_ERRORS);
  const [sending, setSending] = useState(false);
  const { formRef, errorRef, focusError } = useErrorFocus();
  const idPrefix = useId();

  function fail(next) {
    setErrors(next);
    focusError();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const { grades, invalid } = collectGrades(rows, draft, scale);
    if (invalid.length > 0) {
      const message = scaleMessage(scale);
      fail({
        byEnrollment: Object.fromEntries(invalid.map((enrollment) => [enrollment, message])),
        general: [`Revisa ${plural(invalid.length, "nota", "notas")}: no se guardó ninguna.`],
      });
      return;
    }
    if (grades.length === 0) {
      fail({ byEnrollment: {}, general: ["No hay notas nuevas ni cambios para guardar."] });
      return;
    }
    if (askReason) {
      const official = new Set(rows.filter((row) => row.official).map((row) => row.enrollment));
      const missing = [];
      for (const grade of grades) {
        if (!official.has(grade.enrollment)) continue;
        const reason = (reasons[grade.enrollment] ?? "").trim();
        if (reason) grade.reason = reason;
        else missing.push(grade.enrollment);
      }
      if (missing.length > 0) {
        fail({
          byEnrollment: Object.fromEntries(missing.map((enrollment) => [enrollment, REASON_REQUIRED])),
          general: [`Falta el motivo de ${plural(missing.length, "nota oficial", "notas oficiales")}: no se guardó ninguna.`],
        });
        return;
      }
    }
    setSending(true);
    setErrors(NO_ERRORS);
    try {
      await onSave(grades);
    } catch (err) {
      const mapped =
        err.status === 400 ? gradeErrors(err.data, grades) : { byEnrollment: {}, general: apiMessages(err.data?.detail) };
      const marked = Object.keys(mapped.byEnrollment).length;
      if (marked > 0) mapped.general.unshift(`Revisa ${plural(marked, "nota", "notas")}: no se guardó ninguna.`);
      if (mapped.general.length === 0) mapped.general.push("No se pudieron guardar las notas.");
      fail(mapped);
    }
    setSending(false);
  }

  const columns = [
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
    {
      key: "status",
      label: "Estado",
      render: (row) =>
        row.status ?? (
          <span className="sga-dash">
            — <span className="sga-sr-only">sin nota</span>
          </span>
        ),
    },
    {
      key: "grade",
      label: "Nota",
      align: "right",
      render: (row) => {
        const error = errors.byEnrollment[row.enrollment];
        const errorId = `${idPrefix}-${row.enrollment}`;
        return (
          <span className="sga-grade-input">
            <input
              className="sga-input sga-num"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              maxLength={4}
              aria-label={`Nota de ${row.student.full_name}`}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              disabled={readOnly || row.locked}
              value={row.locked ? "" : draft[row.enrollment] ?? ""}
              onChange={(event) => {
                const { value } = event.target;
                setDraft((current) => ({ ...current, [row.enrollment]: value }));
                if (error) {
                  setErrors((current) => {
                    const byEnrollment = { ...current.byEnrollment };
                    delete byEnrollment[row.enrollment];
                    return { ...current, byEnrollment };
                  });
                }
              }}
            />
            {error && (
              <span className="sga-field__error" id={errorId}>
                {error}
              </span>
            )}
          </span>
        );
      },
    },
  ];

  if (askReason && !readOnly && rows.some((row) => row.official)) {
    columns.push({
      key: "reason",
      label: "Motivo del cambio",
      render: (row) =>
        row.official ? (
          <input
            className="sga-input"
            type="text"
            maxLength={500}
            autoComplete="off"
            placeholder="Solo si cambias la nota"
            aria-label={`Motivo del cambio de ${row.student.full_name}`}
            value={reasons[row.enrollment] ?? ""}
            onChange={(event) => {
              const { value } = event.target;
              setReasons((current) => ({ ...current, [row.enrollment]: value }));
              if (errors.byEnrollment[row.enrollment]) {
                setErrors((current) => {
                  const byEnrollment = { ...current.byEnrollment };
                  delete byEnrollment[row.enrollment];
                  return { ...current, byEnrollment };
                });
              }
            }}
          />
        ) : null,
    });
  }

  if (rows.length === 0) {
    return (
      <Card ref={cardRef} tabIndex={-1} className="sga-grade-card" aria-label={caption} title={title} meta={meta}>
        <EmptyState>{empty}</EmptyState>
      </Card>
    );
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate>
      <Card ref={cardRef} tabIndex={-1} className="sga-grade-card" aria-label={caption} flush title={title} meta={meta}>
        <DataTable columns={columns} rows={rows} rowKey="enrollment" caption={caption} />
        {/* Con un 409 la pantalla recarga y puede quedar de solo lectura: el error se conserva. */}
        {(!readOnly || errors.general.length > 0) && (
          <div className="sga-grade-sheet__footer">
            {hint && !readOnly && <p className="sga-grade-sheet__hint">{hint}</p>}
            {errors.general.length > 0 && (
              <div ref={errorRef} tabIndex={-1}>
                {errors.general.map((message) => (
                  <FormError key={message}>{message}</FormError>
                ))}
              </div>
            )}
            {!readOnly && (
              <PageActions>
                <Button type="submit" pending={sending}>
                  Guardar notas
                </Button>
              </PageActions>
            )}
          </div>
        )}
      </Card>
    </form>
  );
}
