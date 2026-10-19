import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";

const STAFF_URL = "/api/academics/my-program/staff/";
const CANDIDATES_URL = "/api/academics/my-program/staff/candidates/";

// Planta docente de la carrera del Admin de Carrera (E2-09 y E2-10), para incrustar en
// MyProgramPage. Agrega profesores registrados en la universidad y los quita sin tocar
// su cuenta. Los candidatos se vuelven a pedir después de cada cambio.
export default function TeachingStaffSection() {
  const [staff, setStaff] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState(false);

  function load() {
    return Promise.all([apiFetch(STAFF_URL), apiFetch(CANDIDATES_URL)])
      .then(([staffData, candidatesData]) => {
        setStaff(staffData);
        setCandidates(candidatesData);
      })
      .catch(() => setError("No se pudo cargar la planta docente."));
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(event) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      await apiFetch(STAFF_URL, { method: "POST", body: { professor: Number(selected) } });
      setSelected("");
      await load();
    } catch (err) {
      setError(err.data?.professor?.join(" ") ?? err.data?.detail ?? "No se pudo agregar al profesor.");
    }
    setSending(false);
  }

  async function handleRemove(member) {
    const { email } = member.professor;
    if (!window.confirm(`¿Quitar a ${email} de la planta docente? Su cuenta no se elimina.`)) {
      return;
    }
    setRemoving(true);
    setError(null);
    try {
      await apiFetch(`${STAFF_URL}${member.id}/`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo quitar al profesor.");
    }
    setRemoving(false);
  }

  return (
    <>
      <h3 className="org-section-title">Planta docente</h3>
      {error && <p className="org-error">{error}</p>}
      {staff === null && !error && <p className="org-empty">Cargando…</p>}
      {staff && (
        <form className="org-toolbar" onSubmit={handleAdd}>
          <select
            className="org-input"
            aria-label="Profesor"
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            required
          >
            <option value="" disabled>
              {candidates.length === 0 ? "No hay profesores para agregar" : "Selecciona un profesor"}
            </option>
            {candidates.map((user) => (
              <option key={user.id} value={user.id}>
                {user.full_name} · {user.email}
              </option>
            ))}
          </select>
          <button className="org-btn-primary" type="submit" disabled={sending || !selected}>
            Agregar a la planta
          </button>
        </form>
      )}
      {staff?.length === 0 && <p className="org-empty">Todavía no hay profesores en la planta docente.</p>}
      {staff?.length > 0 && (
        <table className="org-table">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Correo</th>
              <th>Quitar</th>
            </tr>
          </thead>
          <tbody>
            {staff.map((member) => (
              <tr key={member.id}>
                <td>{member.professor.full_name}</td>
                <td>{member.professor.email}</td>
                <td>
                  <button
                    className="org-btn-small-destructive"
                    type="button"
                    disabled={removing}
                    onClick={() => handleRemove(member)}
                  >
                    Quitar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
