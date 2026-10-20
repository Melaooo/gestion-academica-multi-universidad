import { useEffect, useMemo, useRef, useState } from "react";

import { apiFetch } from "../../api/client";
import { Avatar, Button, Card, DataTable, EmptyState, LoadingRows, Notice, SearchBar } from "../../components/ui";
import { CANDIDATE_LIMIT, CandidatesCount } from "./focus";
import useConfirmation from "./useConfirmation";

const STAFF_URL = "/api/academics/my-program/staff/";
const CANDIDATES_URL = "/api/academics/my-program/staff/candidates/";

function personCell(user) {
  return (
    <span className="sga-table__cell-main">
      <Avatar name={user.full_name} size="sm" />
      {user.full_name}
    </span>
  );
}

// Planta docente de la carrera del Admin de Carrera (E2-09 y E2-10), para incrustar en
// MyProgramPage. Agrega profesores registrados en la universidad y los quita sin tocar
// su cuenta. Los candidatos se vuelven a pedir después de cada cambio. La planta puede ser
// larga, así que va en una tabla (no en tarjetas de persona); los candidatos, en otra con
// un buscador y «Agregar» en cada fila. Cada cambio se anuncia con un aviso de éxito y, como su
// fila desaparece, el foco pasa al buscador (al agregar) o al título de la planta (al quitar).
export default function TeachingStaffSection() {
  const [staff, setStaff] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [success, setSuccess] = useState(null);
  const [confirmation, ask] = useConfirmation();
  const searchRef = useRef(null);
  const staffTitleRef = useRef(null);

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

  const visibleCandidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((user) => user.full_name.toLowerCase().includes(q) || user.email.toLowerCase().includes(q));
  }, [candidates, query]);

  async function handleAdd(user) {
    setSending(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(STAFF_URL, { method: "POST", body: { professor: user.id } });
      await load();
      setSuccess(`Se agregó a ${user.full_name} a la planta docente.`);
      searchRef.current?.focus();
    } catch (err) {
      setError(err.data?.professor?.join(" ") ?? err.data?.detail ?? "No se pudo agregar al profesor.");
    }
    setSending(false);
  }

  async function remove(member) {
    setRemoving(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`${STAFF_URL}${member.id}/`, { method: "DELETE" });
      await load();
      setSuccess(`Se quitó a ${member.professor.full_name} de la planta docente.`);
      staffTitleRef.current?.focus();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo quitar al profesor.");
    }
    setRemoving(false);
  }

  function handleRemove(member) {
    const { full_name, email } = member.professor;
    ask({
      title: `Quitar a ${full_name}`,
      description: `¿Quitar a ${email} de la planta docente? Su cuenta no se elimina.`,
      confirmLabel: "Quitar de la planta",
      onConfirm: () => remove(member),
    });
  }

  const staffColumns = [
    { key: "name", label: "Profesor", render: (member) => personCell(member.professor) },
    { key: "email", label: "Correo", render: (member) => member.professor.email },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      render: (member) => (
        <div className="sga-table__actions">
          <Button
            variant="ghost"
            disabled={removing}
            aria-label={`Quitar a ${member.professor.email}`}
            onClick={() => handleRemove(member)}
          >
            Quitar
          </Button>
        </div>
      ),
    },
  ];

  const candidateColumns = [
    { key: "name", label: "Profesor", render: personCell },
    { key: "email", label: "Correo", render: (user) => user.email },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      render: (user) => (
        <div className="sga-table__actions">
          <Button
            variant="ghost"
            icon="plus"
            disabled={sending}
            aria-label={`Agregar a ${user.email}`}
            onClick={() => handleAdd(user)}
          >
            Agregar
          </Button>
        </div>
      ),
    },
  ];

  return (
    <section className="sga-page__section" aria-label="Planta docente">
      {error && <Notice tone="danger">{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}
      <Card
        flush={staff?.length > 0}
        title={
          <span ref={staffTitleRef} tabIndex={-1}>
            Planta docente
          </span>
        }
        meta={staff ? `${staff.length} ${staff.length === 1 ? "profesor" : "profesores"}` : undefined}
      >
        {staff === null && !error && <LoadingRows rows={3} columns={3} />}
        {staff?.length === 0 && <EmptyState>Todavía no hay profesores en la planta docente.</EmptyState>}
        {staff?.length > 0 && <DataTable columns={staffColumns} rows={staff} caption="Planta docente" />}
      </Card>
      {staff && (
        <Card title="Agregar profesores" meta="Profesores de la universidad que todavía no están en la planta.">
          <div className="sga-page__section">
            <SearchBar
              ref={searchRef}
              label="Buscar profesores para agregar"
              placeholder="Buscar por nombre o correo…"
              value={query}
              onChange={setQuery}
            />
            {candidates.length === 0 ? (
              <EmptyState>No hay profesores para agregar.</EmptyState>
            ) : visibleCandidates.length === 0 ? (
              <EmptyState>Ningún profesor coincide con la búsqueda.</EmptyState>
            ) : (
              <>
                <DataTable
                  columns={candidateColumns}
                  rows={visibleCandidates.slice(0, CANDIDATE_LIMIT)}
                  caption="Profesores para agregar"
                />
                <CandidatesCount total={visibleCandidates.length} />
              </>
            )}
          </div>
        </Card>
      )}
      {confirmation}
    </section>
  );
}
