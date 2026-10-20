import { useId, useState } from "react";

import { apiFetch } from "../../api/client";
import { Avatar, Button, DataTable, Icon, Notice, StatusChip } from "../../components/ui";
import { useInlineFocus } from "./focus";
import useConfirmation from "./useConfirmation";

import "./academics.css";

const STAFF_URL = "/api/academics/my-program/staff/";
const SECTIONS_URL = "/api/academics/sections/";
const MAX_CAPACITY = 200;

// Secciones del curso con sus cupos y su profesor responsable y, para el Admin de Carrera, el
// traspaso de cada una a otro profesor de la planta docente (E2-22). `onTransferred(sectionId, professor)`
// recibe el nuevo profesor para que quien la usa actualice la sección sin volver a cargar el curso.
// Sin `canTransfer` no se ofrece "Traspasar". Con `canEdit` (Admin de Carrera y SuperAdmin) se
// editan los cupos de las secciones activas (E2-13) y `onEdited(section)` recibe la sección como
// la responde la API. También se desactivan, se reactivan (también con `onEdited`) y se elimina la
// última, si está desactivada (E2-14): `onDeleted(sectionId)`. Las acciones van en la última
// columna, como botones ghost; las que cambian algo grave piden confirmación en un diálogo.
export default function SectionsTable({ sections, canTransfer, onTransferred, canEdit, onEdited, onDeleted }) {
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [confirmation, ask] = useConfirmation();
  const hintId = useId();
  // Solo se elimina la última sección de su período, para que sigan de 1 a n sin huecos.
  // Se calcula por período, igual que la API, aunque hoy un curso tenga secciones en uno solo.
  const lastNumbers = {};
  for (const section of sections) {
    const periodId = section.academic_period.id;
    lastNumbers[periodId] = Math.max(lastNumbers[periodId] ?? 0, section.number);
  }

  // Muestra el detail de la API si la acción falla.
  async function run(action) {
    setSending(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo completar la acción.");
    }
    setSending(false);
  }

  function deactivate(section) {
    ask({
      title: `Desactivar la sección ${section.number}`,
      description: `¿Desactivar la sección ${section.number}? No admitirá nuevas inscripciones ni asignaciones.`,
      confirmLabel: "Desactivar sección",
      onConfirm: () =>
        run(async () => {
          onEdited(await apiFetch(`${SECTIONS_URL}${section.id}/deactivate/`, { method: "POST" }));
        }),
    });
  }

  function activate(section) {
    run(async () => {
      onEdited(await apiFetch(`${SECTIONS_URL}${section.id}/activate/`, { method: "POST" }));
    });
  }

  function remove(section) {
    ask({
      title: `Eliminar la sección ${section.number}`,
      description: `¿Eliminar la sección ${section.number}? Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar sección",
      onConfirm: () =>
        run(async () => {
          await apiFetch(`${SECTIONS_URL}${section.id}/`, { method: "DELETE" });
          onDeleted(section.id);
        }),
    });
  }

  function deleteHint(section) {
    if (section.is_active) {
      return "Primero desactívala para poder eliminarla.";
    }
    const lastNumber = lastNumbers[section.academic_period.id];
    if (section.number !== lastNumber) {
      return `Solo se puede eliminar la última sección (la ${lastNumber}).`;
    }
    return undefined;
  }

  const columns = [
    { key: "number", label: "N.º de sección", render: (section) => section.number },
    { key: "capacity", label: "Cupos", align: "right", render: (section) => section.capacity },
    {
      key: "professor",
      label: "Profesor responsable",
      render: (section) =>
        section.professor ? (
          <span className="sga-table__cell-main">
            <Avatar name={section.professor.full_name} size="sm" />
            {section.professor.full_name}
          </span>
        ) : (
          <span className="sga-table__sub">Sin profesor</span>
        ),
    },
    {
      key: "status",
      label: "Situación",
      render: (section) => (
        <StatusChip tone={section.is_active ? "success" : "neutral"}>{section.is_active ? "Activa" : "Desactivada"}</StatusChip>
      ),
    },
  ];

  if (canTransfer || canEdit) {
    columns.push({
      key: "actions",
      label: "Acciones",
      align: "right",
      render: (section) => (
        <div className="sga-table__actions">
          {/* Una sección sin profesor se asigna (E2-15) y una desactivada no admite cambios. */}
          {canTransfer && section.professor && section.is_active && (
            <TransferControl section={section} onTransferred={onTransferred} />
          )}
          {/* Una sección desactivada no admite cambios: la API respondería 409. */}
          {canEdit && section.is_active && <EditControl section={section} onEdited={onEdited} />}
          {/* El aria-label distingue estos botones de los del curso, que se llaman igual (E2-08). */}
          {canEdit &&
            (section.is_active ? (
              <Button
                variant="ghost"
                aria-label={`Desactivar la sección ${section.number}`}
                disabled={sending}
                onClick={() => deactivate(section)}
              >
                Desactivar
              </Button>
            ) : (
              <Button
                variant="ghost"
                aria-label={`Reactivar la sección ${section.number}`}
                disabled={sending}
                onClick={() => activate(section)}
              >
                Reactivar
              </Button>
            ))}
          {canEdit && (
            <Button
              variant="ghost"
              aria-label={`Eliminar la sección ${section.number}`}
              aria-describedby={deleteHint(section) ? `${hintId}-${section.id}` : undefined}
              disabled={sending || deleteHint(section) !== undefined}
              title={deleteHint(section)}
              onClick={() => remove(section)}
            >
              Eliminar
            </Button>
          )}
          {/* El motivo de que Eliminar esté deshabilitado, también para lectores de pantalla. */}
          {canEdit && deleteHint(section) && (
            <span className="sga-sr-only" id={`${hintId}-${section.id}`}>
              {deleteHint(section)}
            </span>
          )}
        </div>
      ),
    });
  }

  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      <DataTable columns={columns} rows={sections} caption="Secciones del curso" />
      {confirmation}
    </>
  );
}

// El mensaje de un error de la API: el del campo si lo hay, si no el `detail` (409), si no uno genérico.
function apiError(err, fields, fallback) {
  for (const field of fields) {
    if (err.data?.[field]) {
      return err.data[field].join(" ");
    }
  }
  return err.data?.detail ?? fallback;
}

// Campo numérico compacto para editar o agregar cupos dentro de una fila.
// Con `errorId`, el campo queda inválido y descrito por el mensaje de error.
function CapacityInput({ label, value, onChange, inputRef, errorId }) {
  return (
    <input
      ref={inputRef}
      className="sga-input sga-academics-inline__number"
      type="number"
      min="1"
      max={MAX_CAPACITY}
      required
      aria-label={label}
      aria-invalid={errorId ? true : undefined}
      aria-describedby={errorId}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

// Error de un formulario dentro de una fila: debajo de sus controles.
function InlineError({ id, children }) {
  if (!children) return null;
  return (
    <p className="sga-field__error sga-academics-inline__error" id={id} role="alert">
      {children}
    </p>
  );
}

// Botón que abre en la misma fila el campo de cupos, con los actuales (E2-13). El número no
// se edita: las secciones van de 1 a n.
function EditControl({ section, onEdited }) {
  const [open, setOpen] = useState(false);
  const [capacity, setCapacity] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const { openerRef, fieldRef } = useInlineFocus(open);
  const errorId = useId();

  function handleOpen() {
    setCapacity(String(section.capacity));
    setError(null);
    setOpen(true);
  }

  function handleCancel() {
    setOpen(false);
    setError(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      const result = await apiFetch(`${SECTIONS_URL}${section.id}/`, {
        method: "PATCH",
        body: { capacity: Number(capacity) },
      });
      onEdited(result);
      setOpen(false);
    } catch (err) {
      setError(apiError(err, ["capacity"], "No se pudo editar la sección."));
    }
    setSending(false);
  }

  if (!open) {
    return (
      <Button ref={openerRef} variant="ghost" aria-label={`Editar cupos de la sección ${section.number}`} onClick={handleOpen}>
        Editar
      </Button>
    );
  }

  return (
    <form className="sga-academics-inline" onSubmit={handleSubmit}>
      <CapacityInput
        inputRef={fieldRef}
        label={`Cupos de la sección ${section.number}`}
        value={capacity}
        onChange={setCapacity}
        errorId={error ? errorId : undefined}
      />
      <Button type="submit" disabled={sending}>
        Guardar
      </Button>
      <Button variant="secondary" onClick={handleCancel}>
        Cancelar
      </Button>
      <InlineError id={errorId}>{error}</InlineError>
    </form>
  );
}

// Botón "Agregar sección" bajo la tabla (E2-13). Pide solo los cupos, partiendo de
// `defaultCapacity`; la API la agrega al final del curso, en el período de la sección 1.
// `onAdded(section)` recibe la sección nueva.
export function AddSectionControl({ courseId, defaultCapacity, onAdded }) {
  const [open, setOpen] = useState(false);
  const [capacity, setCapacity] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const { openerRef, fieldRef } = useInlineFocus(open);
  const errorId = useId();

  function handleOpen() {
    setCapacity(defaultCapacity ? String(defaultCapacity) : "");
    setError(null);
    setOpen(true);
  }

  function handleCancel() {
    setOpen(false);
    setError(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      const result = await apiFetch(SECTIONS_URL, {
        method: "POST",
        body: { course: courseId, capacity: Number(capacity) },
      });
      onAdded(result);
      setOpen(false);
    } catch (err) {
      setError(apiError(err, ["capacity", "course"], "No se pudo agregar la sección."));
    }
    setSending(false);
  }

  if (!open) {
    return (
      <Button ref={openerRef} variant="secondary" icon="plus" onClick={handleOpen}>
        Agregar sección
      </Button>
    );
  }

  return (
    <form className="sga-academics-inline" onSubmit={handleSubmit}>
      <CapacityInput
        inputRef={fieldRef}
        label="Cupos de la nueva sección"
        value={capacity}
        onChange={setCapacity}
        errorId={error ? errorId : undefined}
      />
      <Button type="submit" disabled={sending}>
        Agregar
      </Button>
      <Button variant="secondary" onClick={handleCancel}>
        Cancelar
      </Button>
      <InlineError id={errorId}>{error}</InlineError>
    </form>
  );
}

// Botón que abre la elección del nuevo profesor. La planta docente se pide recién al abrirlo,
// y el profesor actual no se ofrece como destino. Antes de traspasar se confirma en un diálogo.
function TransferControl({ section, onTransferred }) {
  const [open, setOpen] = useState(false);
  const [staff, setStaff] = useState(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [confirmation, ask] = useConfirmation();
  const { openerRef, fieldRef } = useInlineFocus(open);
  const errorId = useId();

  async function handleOpen() {
    setOpen(true);
    setError(null);
    try {
      setStaff(await apiFetch(STAFF_URL));
    } catch {
      setError("No se pudo cargar la planta docente.");
    }
  }

  function handleCancel() {
    setOpen(false);
    setSelected("");
    setError(null);
  }

  async function transfer(target) {
    setSending(true);
    setError(null);
    try {
      const result = await apiFetch(`/api/academics/sections/${section.id}/transfer/`, {
        method: "POST",
        body: { professor: target.id },
      });
      onTransferred(section.id, result.professor);
      handleCancel();
    } catch (err) {
      setError(err.data?.professor?.join(" ") ?? err.data?.detail ?? "No se pudo traspasar la sección.");
    }
    setSending(false);
  }

  function handleSubmit(event) {
    event.preventDefault();
    const target = staff?.find((member) => String(member.professor.id) === selected)?.professor;
    if (!target) return;
    const current = section.professor.full_name;
    ask({
      title: `Traspasar la sección ${section.number}`,
      description: `¿Traspasar la sección ${section.number} de ${current} a ${target.full_name}? Conserva todo lo registrado y ${current} dejará de poder modificarla.`,
      confirmLabel: "Traspasar sección",
      tone: "primary",
      onConfirm: () => transfer(target),
    });
  }

  if (!open) {
    return (
      <Button ref={openerRef} variant="ghost" aria-label={`Traspasar la sección ${section.number}`} onClick={handleOpen}>
        Traspasar
      </Button>
    );
  }

  const options = (staff ?? []).filter((member) => member.professor.id !== section.professor.id);
  return (
    <form className="sga-academics-inline" onSubmit={handleSubmit}>
      <div className="sga-select-wrap">
        <select
          ref={fieldRef}
          className="sga-input sga-select"
          aria-label={`Nuevo profesor de la sección ${section.number}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={selected}
          onChange={(event) => setSelected(event.target.value)}
          required
        >
          <option value="" disabled>
            {staff && options.length === 0 ? "No hay otros profesores" : "Selecciona un profesor"}
          </option>
          {options.map((member) => (
            <option key={member.id} value={member.professor.id}>
              {member.professor.full_name} · {member.professor.email}
            </option>
          ))}
        </select>
        <Icon name="chevron" size={16} className="sga-select__chevron" />
      </div>
      {/* Sin elegir, el selector `required` lo avisa al enviar; solo sin opciones no hay a quién traspasar. */}
      <Button type="submit" disabled={sending || (staff !== null && options.length === 0)}>
        Confirmar traspaso
      </Button>
      <Button variant="secondary" onClick={handleCancel}>
        Cancelar
      </Button>
      <InlineError id={errorId}>{error}</InlineError>
      {confirmation}
    </form>
  );
}
