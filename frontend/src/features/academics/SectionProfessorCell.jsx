import { useId, useState } from "react";

import { apiFetch } from "../../api/client";
import { Button, Icon } from "../../components/ui";
import { useInlineFocus } from "./focus";

import "./academics.css";

// Botón "Asignar" o "Cambiar" profesor de una sección, con su selector en la misma fila (E2-15).
// El profesor se elige entre la planta docente de la carrera (`staff`, que carga la página una
// sola vez). La API responde con el profesor asignado y `onAssigned` lo recibe para actualizar
// la fila. Una sección desactivada no admite nuevas asignaciones (la API responde 409), así que
// no se ofrece. Al abrir, el foco va al selector; al guardar o cancelar, vuelve al botón.
export default function SectionProfessorCell({ section, staff, onAssigned }) {
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const { openerRef, fieldRef } = useInlineFocus(editing);
  const errorId = useId();

  if (!section.is_active) {
    return (
      <span className="sga-dash">
        —<span className="sga-sr-only"> sin acciones: sección desactivada</span>
      </span>
    );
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
    if (!selected) return;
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
      <Button
        ref={openerRef}
        variant="ghost"
        disabled={staff === null}
        aria-label={`${section.professor ? "Cambiar" : "Asignar"} profesor de ${label}`}
        onClick={() => setEditing(true)}
      >
        {section.professor ? "Cambiar" : "Asignar"}
      </Button>
    );
  }

  return (
    <form className="sga-academics-inline" onSubmit={handleSave}>
      <div className="sga-select-wrap">
        <select
          ref={fieldRef}
          className="sga-input sga-select"
          aria-label={`Profesor de ${label}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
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
        <Icon name="chevron" size={16} className="sga-select__chevron" />
      </div>
      {/* Sin elegir, el selector `required` lo avisa al enviar; solo sin opciones no hay nada que guardar. */}
      <Button type="submit" disabled={sending || options.length === 0}>
        Guardar
      </Button>
      <Button variant="secondary" onClick={close}>
        Cancelar
      </Button>
      {error && (
        <p className="sga-field__error sga-academics-inline__error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
