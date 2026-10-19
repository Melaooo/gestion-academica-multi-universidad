import { useState } from "react";

import { apiFetch } from "../../api/client";

const STAFF_URL = "/api/academics/my-program/staff/";

// Secciones del curso con su profesor responsable y, para el Admin de Carrera, el traspaso
// de cada una a otro profesor de la planta docente (E2-22). `onTransferred(sectionId, professor)`
// recibe el nuevo profesor para que quien la usa actualice la sección sin volver a cargar el curso.
// Sin `canTransfer` la tabla es solo de lectura y no muestra la columna "Traspasar".
export default function SectionsTable({ sections, canTransfer, onTransferred }) {
  return (
    <table className="org-table">
      <thead>
        <tr>
          <th>N.º de sección</th>
          <th>Profesor responsable</th>
          <th>Situación</th>
          {canTransfer && <th>Traspasar</th>}
        </tr>
      </thead>
      <tbody>
        {sections.map((section) => (
          <tr key={section.id} className={section.is_active ? undefined : "academics-row-inactive"}>
            <td>{section.number}</td>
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
          </tr>
        ))}
      </tbody>
    </table>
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
