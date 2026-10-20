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
  LoadingRows,
  Metric,
  MetricStrip,
  Notice,
  PageActions,
  SearchBar,
} from "../../components/ui";
import { CANDIDATE_LIMIT, CandidatesCount } from "./focus";
import useConfirmation from "./useConfirmation";

const SECTIONS_URL = "/api/academics/sections/";

// Nombre con avatar, como las tablas de personas del Figma (J3-01).
function personCell(user) {
  return (
    <span className="sga-table__cell-main">
      <Avatar name={user.full_name} size="sm" />
      {user.full_name}
    </span>
  );
}

// Alumnos de una sección para el Admin de Carrera: inscribe a un alumno registrado en la
// universidad (E2-16) y lo desinscribe (E2-17). La inscripción solo registra que el alumno
// pertenece a la sección en la plataforma, no es una toma de ramos. Desinscribir lo desactiva
// en la API, así que puede volver a inscribirse. Una sección desactivada no admite cambios.
// La tabla de inscritos sigue el Figma J3-01; para inscribir, un buscador sobre los candidatos.
// Cada cambio se anuncia con un aviso de éxito y, como su fila desaparece, el foco pasa al
// buscador (al inscribir) o al título de los inscritos (al desinscribir).
export default function SectionEnrollmentsPage() {
  const { id } = useParams();
  const studentsUrl = `${SECTIONS_URL}${id}/students/`;
  const [section, setSection] = useState(undefined);
  const [students, setStudents] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [success, setSuccess] = useState(null);
  const [confirmation, ask] = useConfirmation();
  const searchRef = useRef(null);
  const studentsTitleRef = useRef(null);

  const label = section ? `${section.course.code} · sección ${section.number}` : "Sección";
  const editable = section?.is_active;

  usePageTitle(section ? `Alumnos · ${label}` : "Alumnos de la sección", [
    { label: "Inicio", to: "/inicio" },
    { label: "Secciones", to: "/secciones" },
    { label },
  ]);

  function showLoadError(err) {
    setError(err.status === 404 ? "La sección no existe." : "No se pudieron cargar los alumnos.");
  }

  // Los inscritos y los candidatos se vuelven a pedir después de cada cambio.
  function load() {
    return Promise.all([apiFetch(studentsUrl), apiFetch(`${studentsUrl}candidates/`)])
      .then(([studentsData, candidatesData]) => {
        setStudents(studentsData);
        setCandidates(candidatesData);
      })
      .catch(showLoadError);
  }

  // La API no tiene un detalle de sección: se busca en la lista de las secciones de la carrera,
  // una sola vez al entrar, porque la sección no cambia al inscribir o desinscribir.
  useEffect(() => {
    apiFetch(SECTIONS_URL)
      .then((sections) => setSection(sections.find((s) => s.id === Number(id)) ?? null))
      .catch(showLoadError);
    load();
  }, [id]);

  // El buscador filtra los candidatos por nombre o correo, en el navegador.
  const visibleCandidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((user) => user.full_name.toLowerCase().includes(q) || user.email.toLowerCase().includes(q));
  }, [candidates, query]);

  async function handleEnroll(user) {
    setSending(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(studentsUrl, { method: "POST", body: { student: user.id } });
      await load();
      setSuccess(`Se inscribió a ${user.full_name} en la sección.`);
      searchRef.current?.focus();
    } catch (err) {
      setError(err.data?.student?.join(" ") ?? err.data?.detail ?? "No se pudo inscribir al alumno.");
    }
    setSending(false);
  }

  async function unenroll(enrollment) {
    setSending(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`${studentsUrl}${enrollment.id}/`, { method: "DELETE" });
      await load();
      setSuccess(`Se desinscribió a ${enrollment.student.full_name} de la sección.`);
      studentsTitleRef.current?.focus();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo desinscribir al alumno.");
    }
    setSending(false);
  }

  function handleUnenroll(enrollment) {
    const { full_name, email } = enrollment.student;
    ask({
      title: `Desinscribir a ${full_name}`,
      description: `¿Desinscribir a ${email} de esta sección? Podrá volver a inscribirse.`,
      confirmLabel: "Desinscribir",
      onConfirm: () => unenroll(enrollment),
    });
  }

  const studentColumns = [
    { key: "name", label: "Alumno", render: (enrollment) => personCell(enrollment.student) },
    { key: "email", label: "Correo", render: (enrollment) => enrollment.student.email },
    ...(editable
      ? [
          {
            key: "actions",
            label: "Acciones",
            align: "right",
            render: (enrollment) => (
              <div className="sga-table__actions">
                <Button
                  variant="ghost"
                  disabled={sending}
                  aria-label={`Desinscribir a ${enrollment.student.email}`}
                  onClick={() => handleUnenroll(enrollment)}
                >
                  Desinscribir
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const candidateColumns = [
    { key: "name", label: "Alumno", render: personCell },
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
            aria-label={`Inscribir a ${user.email}`}
            onClick={() => handleEnroll(user)}
          >
            Inscribir
          </Button>
        </div>
      ),
    },
  ];

  const loading = students === null && !error;

  return (
    <div className="sga-page">
      {error && <Notice tone="danger">{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}
      {section === null && !error && <Notice tone="danger">La sección no existe.</Notice>}
      {loading && (
        <Card title="Alumnos inscritos">
          <LoadingRows rows={4} columns={3} />
        </Card>
      )}
      {section && students && (
        <>
          <MetricStrip>
            <Metric label="Inscritos" value={students.length} caption="alumnos en la sección" />
            <Metric label="Cupos" value={section.capacity} caption={`sección ${section.number}`} />
            <Metric label="Período" value={section.academic_period.code} caption={section.course.name} />
          </MetricStrip>
          {!editable && (
            <Notice tone="warning">
              La sección está desactivada: se pueden ver los alumnos, pero no cambiarlos.
            </Notice>
          )}
          <Card
            flush={students.length > 0}
            title={
              <span ref={studentsTitleRef} tabIndex={-1}>
                Alumnos inscritos
              </span>
            }
            meta={`${students.length} ${students.length === 1 ? "alumno" : "alumnos"}`}
          >
            {students.length === 0 ? (
              <EmptyState>Todavía no hay alumnos inscritos en esta sección.</EmptyState>
            ) : (
              <DataTable columns={studentColumns} rows={students} caption="Alumnos inscritos" />
            )}
          </Card>
          {editable && (
            <Card title="Inscribir alumnos" meta="Alumnos de la universidad que todavía no están en la sección.">
              <div className="sga-page__section">
                <SearchBar
                  ref={searchRef}
                  label="Buscar alumnos para inscribir"
                  placeholder="Buscar por nombre o correo…"
                  value={query}
                  onChange={setQuery}
                />
                {candidates.length === 0 ? (
                  <EmptyState>No hay alumnos para inscribir.</EmptyState>
                ) : visibleCandidates.length === 0 ? (
                  <EmptyState>Ningún alumno coincide con la búsqueda.</EmptyState>
                ) : (
                  <>
                    <DataTable
                      columns={candidateColumns}
                      rows={visibleCandidates.slice(0, CANDIDATE_LIMIT)}
                      caption="Alumnos para inscribir"
                    />
                    <CandidatesCount total={visibleCandidates.length} />
                  </>
                )}
              </div>
            </Card>
          )}
        </>
      )}
      <PageActions>
        <Button variant="secondary" size="lg" icon="arrow-left" to="/secciones">
          Volver a las secciones
        </Button>
      </PageActions>
      {confirmation}
    </div>
  );
}
