import { useState } from "react";

import { apiFetch } from "../../api/client";

const STAFF_URL = "/api/academics/my-program/staff/";
const SECTIONS_URL = "/api/academics/sections/";
const MAX_CAPACITY = 200;

// Secciones del curso con sus cupos y su profesor responsable y, para el Admin de Carrera, el
// traspaso de cada una a otro profesor de la planta docente (E2-22). `onTransferred(sectionId, professor)`
// recibe el nuevo profesor para que quien la usa actualice la sección sin volver a cargar el curso.
// Sin `canTransfer` no se muestra la columna "Traspasar". Con `canEdit` (Admin de Carrera y
// SuperAdmin) se editan los cupos de las secciones activas (E2-13) y `onEdited(section)` recibe
// la sección como la responde la API. También se desactivan, se reactivan (también con
// `onEdited`) y se elimina la última, si está desactivada (E2-14): `onDeleted(sectionId)`.
export default function SectionsTable({ sections, canTransfer, onTransferred, canEdit, onEdited, onDeleted }) {
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  // Solo se elimina la última sección de su período, para que sigan de 1 a n sin huecos.
  // Se calcula por período, igual que la API, aunque hoy un curso tenga secciones en uno solo.
  const lastNumbers = {};
  for (const section of sections) {
    const periodId = section.academic_period.id;
    lastNumbers[periodId] = Math.max(lastNumbers[periodId] ?? 0, section.number);
  }

  // Pide confirmación si corresponde y muestra el detail de la API si la acción falla.
  async function run(action, confirmation) {
    if (confirmation && !window.confirm(confirmation)) {
      return;
    }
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
    run(async () => {
      onEdited(await apiFetch(`${SECTIONS_URL}${section.id}/deactivate/`, { method: "POST" }));
    }, `¿Desactivar la sección ${section.number}? No admitirá nuevas inscripciones ni asignaciones.`);
  }

  function activate(section) {
    run(async () => {
      onEdited(await apiFetch(`${SECTIONS_URL}${section.id}/activate/`, { method: "POST" }));
    });
  }

  function remove(section) {
    run(async () => {
      await apiFetch(`${SECTIONS_URL}${section.id}/`, { method: "DELETE" });
      onDeleted(section.id);
    }, `¿Eliminar la sección ${section.number}? Esta acción no se puede deshacer.`);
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

  return (
    <>
      {error && <p className="org-error">{error}</p>}
      <table className="org-table">
        <thead>
          <tr>
            <th>N.º de sección</th>
            <th>Cupos</th>
            <th>Profesor responsable</th>
            <th>Situación</th>
            {canTransfer && <th>Traspasar</th>}
            {canEdit && <th>Editar</th>}
            {canEdit && <th>Disponibilidad</th>}
            {canEdit && <th>Eliminar</th>}
          </tr>
        </thead>
        <tbody>
          {sections.map((section) => (
            <tr key={section.id} className={section.is_active ? undefined : "academics-row-inactive"}>
              <td>{section.number}</td>
              <td>{section.capacity}</td>
              <td>{section.professor ? section.professor.full_name : "Sin profesor"}</td>
              <td>
                <span className={`org-badge ${section.is_active ? "org-badge-active" : "org-badge-inactive"}`}>
                  {section.is_active ? "Activa" : "Desactivada"}
                </span>
              </td>
              {canTransfer && (
                <td>
                  {/* Una sección sin profesor se asigna (E2-15) y una desactivada no admite cambios. */}
                  {section.professor && section.is_active ? (
                    <TransferControl section={section} onTransferred={onTransferred} />
                  ) : (
                    "—"
                  )}
                </td>
              )}
              {canEdit && (
                <td>
                  {/* Una sección desactivada no admite cambios: la API respondería 409. */}
                  {section.is_active ? <EditControl section={section} onEdited={onEdited} /> : "—"}
                </td>
              )}
              {/* El aria-label distingue estos botones de los del curso, que se llaman igual (E2-08). */}
              {canEdit && (
                <td>
                  {section.is_active ? (
                    <button
                      className="org-btn-small"
                      type="button"
                      aria-label={`Desactivar la sección ${section.number}`}
                      disabled={sending}
                      onClick={() => deactivate(section)}
                    >
                      Desactivar
                    </button>
                  ) : (
                    <button
                      className="org-btn-small"
                      type="button"
                      aria-label={`Reactivar la sección ${section.number}`}
                      disabled={sending}
                      onClick={() => activate(section)}
                    >
                      Reactivar
                    </button>
                  )}
                </td>
              )}
              {canEdit && (
                <td>
                  <button
                    className="org-btn-small-destructive"
                    type="button"
                    aria-label={`Eliminar la sección ${section.number}`}
                    disabled={sending || deleteHint(section) !== undefined}
                    title={deleteHint(section)}
                    onClick={() => remove(section)}
                  >
                    Eliminar
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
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

// Botón que abre en la misma fila el campo de cupos, con los actuales (E2-13). El número no
// se edita: las secciones van de 1 a n.
function EditControl({ section, onEdited }) {
  const [open, setOpen] = useState(false);
  const [capacity, setCapacity] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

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
      <button className="org-btn-small" type="button" onClick={handleOpen}>
        Editar
      </button>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <input
        className="org-input academics-capacity-input"
        type="number"
        min="1"
        max={MAX_CAPACITY}
        required
        aria-label={`Cupos de la sección ${section.number}`}
        value={capacity}
        onChange={(event) => setCapacity(event.target.value)}
      />{" "}
      <button className="org-btn-primary" type="submit" disabled={sending}>
        Guardar
      </button>{" "}
      <button className="org-btn-secondary" type="button" onClick={handleCancel}>
        Cancelar
      </button>
      {error && <p className="org-error">{error}</p>}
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
      <div className="org-actions">
        <button className="org-btn-secondary" type="button" onClick={handleOpen}>
          Agregar sección
        </button>
      </div>
    );
  }

  // El error va fuera del formulario, que es una fila (org-actions), para que quede debajo.
  return (
    <>
      <form className="org-actions" onSubmit={handleSubmit}>
        <input
          className="org-input academics-capacity-input"
          type="number"
          min="1"
          max={MAX_CAPACITY}
          required
          aria-label="Cupos de la nueva sección"
          value={capacity}
          onChange={(event) => setCapacity(event.target.value)}
        />
        <button className="org-btn-primary" type="submit" disabled={sending}>
          Agregar
        </button>
        <button className="org-btn-secondary" type="button" onClick={handleCancel}>
          Cancelar
        </button>
      </form>
      {error && <p className="org-error">{error}</p>}
    </>
  );
}

// Botón que abre la elección del nuevo profesor. La planta docente se pide recién al abrirlo,
// y el profesor actual no se ofrece como destino.
function TransferControl({ section, onTransferred }) {
  const [open, setOpen] = useState(false);
  const [staff, setStaff] = useState(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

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

  async function handleSubmit(event) {
    event.preventDefault();
    const target = staff.find((member) => String(member.professor.id) === selected).professor;
    const message = `¿Traspasar la sección ${section.number} de ${section.professor.full_name} a ${target.full_name}? Conserva todo lo registrado y ${section.professor.full_name} dejará de poder modificarla.`;
    if (!window.confirm(message)) {
      return;
    }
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

  if (!open) {
    return (
      <button className="org-btn-small" type="button" onClick={handleOpen}>
        Traspasar
      </button>
    );
  }

  const options = (staff ?? []).filter((member) => member.professor.id !== section.professor.id);
  return (
    <form onSubmit={handleSubmit}>
      <select
        className="org-input"
        aria-label={`Nuevo profesor de la sección ${section.number}`}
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
      </select>{" "}
      <button className="org-btn-primary" type="submit" disabled={sending || !selected}>
        Confirmar traspaso
      </button>{" "}
      <button className="org-btn-secondary" type="button" onClick={handleCancel}>
        Cancelar
      </button>
      {error && <p className="org-error">{error}</p>}
    </form>
  );
}
