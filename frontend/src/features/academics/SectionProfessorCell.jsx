import { useState } from "react";

import { apiFetch } from "../../api/client";

// Botón "Asignar" o "Cambiar" profesor de una sección, con su selector (E2-15). El profesor se
// elige entre la planta docente de la carrera (`staff`, que carga la página una sola vez). La
// API responde con el profesor asignado y `onAssigned` lo recibe para actualizar la fila. Una
// sección desactivada no admite nuevas asignaciones (la API responde 409), así que no se ofrece.
export default function SectionProfessorCell({ section, staff, onAssigned }) {
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  if (!section.is_active) {
    return <span className="academics-muted">—</span>;
  }

  const label = `${section.course.code} · sección ${section.number}`;
  // Al cambiar, el profesor actual no se ofrece: elegirlo de nuevo no cambiaría nada.
  const options = (staff ?? []).filter((member) => member.professor.id !== section.professor?.id);

  function close() {
    setEditing(false);
    setSelected("");
    setError(null);
  }

  async function handleSave(event) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      const assigned = await apiFetch(`/api/academics/sections/${section.id}/professor/`, {
        method: "PUT",
        body: { professor: Number(selected) },
      });
      onAssigned(assigned.professor);
      close();
    } catch (err) {
      setError(err.data?.professor?.join(" ") ?? err.data?.detail ?? "No se pudo asignar al profesor.");
    }
    setSending(false);
  }

  if (!editing) {
    return (
      <button
        className="org-btn-small"
        type="button"
        disabled={staff === null}
        aria-label={`${section.professor ? "Cambiar" : "Asignar"} profesor de ${label}`}
        onClick={() => setEditing(true)}
      >
        {section.professor ? "Cambiar" : "Asignar"}
      </button>
    );
  }

  return (
    <form className="academics-inline-form" onSubmit={handleSave}>
      <select
        className="org-input"
        aria-label={`Profesor de ${label}`}
        value={selected}
        onChange={(event) => setSelected(event.target.value)}
        required
      >
        <option value="" disabled>
          {options.length > 0
            ? "Selecciona un profesor"
            : section.professor
              ? "No hay otros profesores en la planta docente"
              : "No hay profesores en la planta docente"}
        </option>
        {options.map((member) => (
          <option key={member.id} value={member.professor.id}>
            {member.professor.full_name} · {member.professor.email}
          </option>
        ))}
      </select>
      {error && <p className="org-error">{error}</p>}
      <div className="org-actions">
        <button className="org-btn-primary" type="submit" disabled={sending || !selected}>
          Guardar
        </button>
        <button className="org-btn-secondary" type="button" onClick={close}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
