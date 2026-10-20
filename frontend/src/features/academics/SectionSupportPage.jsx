import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import {
  Avatar,
  Button,
  Card,
  DataTable,
  EmptyState,
  FilterChips,
  LoadingRows,
  Notice,
  SearchBar,
  StatusChip,
} from "../../components/ui";
import { ROLE_NAMES } from "../platform/session";
import { CANDIDATE_LIMIT, CandidatesCount } from "./focus";
import useConfirmation from "./useConfirmation";

import "./academics.css";

const SUPPORT_ROLES = ["teaching_assistant", "grader"];

// Ayudantes y correctores de una sección del Profesor (E2-18 y E2-19), como «Asignar profesor»
// del Figma (J1-04): una tarjeta por persona asignada (avatar, nombre, correo y su rol) con
// «Quitar», y los candidatos del rol elegido en una tabla con «Asignar». Asigna a un usuario
// registrado en la universidad con ese rol de apoyo y lo quita sin tocar su cuenta. Si la
// universidad no usa roles de apoyo (E1-09), no se ofrece asignar, pero sí quitar. Cada cambio
// se anuncia con un aviso de éxito y el foco pasa al buscador (al asignar) o al título
// «Asignados» (al quitar), porque la fila o la tarjeta de la persona desaparece.
export default function SectionSupportPage() {
  const { sectionId } = useParams();
  const supportUrl = `/api/academics/my-sections/${sectionId}/support/`;
  const [data, setData] = useState(null);
  const [role, setRole] = useState(SUPPORT_ROLES[0]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [success, setSuccess] = useState(null);
  const [confirmation, ask] = useConfirmation();
  const searchRef = useRef(null);
  const assignedTitleRef = useRef(null);

  usePageTitle("Ayudantes y correctores", [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis secciones", to: "/mis-secciones" },
    { label: "Ayudantes y correctores" },
  ]);

  function load() {
    return apiFetch(supportUrl)
      .then(setData)
      .catch((err) => setError(err.status === 404 ? "La sección no existe." : "No se pudo cargar el apoyo de la sección."));
  }

  useEffect(() => {
    load();
  }, [supportUrl]);

  // Candidatos del rol elegido, filtrados por nombre o correo en el navegador.
  const candidates = useMemo(() => {
    const all = data?.candidates[role] ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((user) => user.full_name.toLowerCase().includes(q) || user.email.toLowerCase().includes(q));
  }, [data, role, query]);

  async function handleAssign(user) {
    setSending(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(supportUrl, { method: "POST", body: { user: user.id, role } });
      await load();
      setSuccess(`Se asignó a ${user.full_name} como ${ROLE_NAMES[role].toLowerCase()}.`);
      searchRef.current?.focus();
    } catch (err) {
      setError(err.data?.user?.join(" ") ?? err.data?.role?.join(" ") ?? err.data?.detail ?? "No se pudo asignar al usuario.");
    }
    setSending(false);
  }

  async function remove(member) {
    setRemoving(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`${supportUrl}${member.id}/`, { method: "DELETE" });
      await load();
      setSuccess(`Se quitó a ${member.user.full_name} de la sección.`);
      assignedTitleRef.current?.focus();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo quitar al usuario.");
    }
    setRemoving(false);
  }

  function handleRemove(member) {
    const { full_name, email } = member.user;
    ask({
      title: `Quitar a ${full_name}`,
      description: `¿Quitar a ${full_name} (${email}) de la sección? Su cuenta no se elimina.`,
      confirmLabel: "Quitar de la sección",
      onConfirm: () => remove(member),
    });
  }

  const candidateColumns = [
    {
      key: "name",
      label: "Usuario",
      render: (user) => (
        <span className="sga-table__cell-main">
          <Avatar name={user.full_name} size="sm" />
          {user.full_name}
        </span>
      ),
    },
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
            aria-label={`Asignar a ${user.full_name} como ${ROLE_NAMES[role]}`}
            onClick={() => handleAssign(user)}
          >
            Asignar
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="sga-page">
      {error && <Notice tone="danger">{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}
      {!data && !error && (
        <Card>
          <LoadingRows rows={3} columns={3} />
        </Card>
      )}
      {data && !data.enabled && <Notice tone="info">Tu universidad no usa ayudantes ni correctores.</Notice>}
      {data && (
        <section className="sga-page__section" aria-labelledby="academics-support-assigned">
          <h2
            className="sga-page__section-title"
            id="academics-support-assigned"
            ref={assignedTitleRef}
            tabIndex={-1}
          >
            Asignados
          </h2>
          {data.assignments.length === 0 && <EmptyState>Esta sección no tiene ayudantes ni correctores.</EmptyState>}
          {data.assignments.map((member) => (
            <Card key={member.id} as="article">
              <div className="sga-academics-person">
                <Avatar name={member.user.full_name} size="lg" />
                <div className="sga-academics-person__body">
                  <p className="sga-academics-person__name">{member.user.full_name}</p>
                  <p className="sga-academics-person__meta">{member.user.email}</p>
                  <div className="sga-academics-person__chips">
                    <StatusChip tone="info">{ROLE_NAMES[member.role]}</StatusChip>
                  </div>
                </div>
                <Button
                  variant="danger"
                  disabled={removing}
                  aria-label={`Quitar a ${member.user.full_name}`}
                  onClick={() => handleRemove(member)}
                >
                  Quitar
                </Button>
              </div>
            </Card>
          ))}
        </section>
      )}
      {data?.enabled && (
        <Card title="Candidatos" meta="Usuarios de la universidad con el rol de apoyo elegido.">
          <div className="sga-page__section">
            <FilterChips
              label="Rol"
              value={role}
              onChange={setRole}
              options={SUPPORT_ROLES.map((value) => ({
                value,
                label: ROLE_NAMES[value],
                count: data.candidates[value].length,
              }))}
            />
            <SearchBar
              ref={searchRef}
              label="Buscar candidatos"
              placeholder="Buscar por nombre o correo…"
              value={query}
              onChange={setQuery}
            />
            {data.candidates[role].length === 0 ? (
              <EmptyState>No hay usuarios para asignar.</EmptyState>
            ) : candidates.length === 0 ? (
              <EmptyState>Ningún usuario coincide con la búsqueda.</EmptyState>
            ) : (
              <>
                <DataTable columns={candidateColumns} rows={candidates.slice(0, CANDIDATE_LIMIT)} caption="Candidatos" />
                <CandidatesCount total={candidates.length} />
              </>
            )}
          </div>
        </Card>
      )}
      {confirmation}
    </div>
  );
}
