import { useEffect, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, Field, FormError, FormGrid, Notice, PageActions, Select } from "../../components/ui";
import { useErrorFocus } from "./focus";
import { fieldError } from "./PeriodForm";

import "./academics.css";

const UNIVERSITIES_URL = "/api/institutions/universities/";
const FACULTIES_URL = "/api/organization/faculties/";
const PROGRAMS_URL = "/api/organization/programs/";
const MY_PROGRAM_URL = "/api/organization/my-program/";
const PERIODS_URL = "/api/academics/periods/";
const COURSES_URL = "/api/academics/courses/";
// Los mismos máximos que valida la API (E2-11); el navegador avisa antes de enviar.
const MAX_SECTIONS = 20;
const MAX_CAPACITY = 200;

// Crear un curso en una carrera (E2-05), como la pantalla «03 Crear curso» del Figma (J1-03):
// tarjeta «Datos del curso» en dos columnas y el par «Crear curso / Cancelar».
// El Admin de Carrera crea siempre en la suya; el SuperAdmin, que no tiene carrera
// propia, elige primero la universidad y luego una de sus carreras activas.
// Junto con el curso se crean sus secciones (E2-11): se elige un período activo de
// la universidad, cuántas secciones (numeradas desde 1) y los cupos de cada una.
export default function NewCoursePage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const navigate = useNavigate();
  const [universities, setUniversities] = useState(null);
  const [faculties, setFaculties] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [periods, setPeriods] = useState([]);
  const [universityId, setUniversityId] = useState("");
  const [programId, setProgramId] = useState("");
  const [periodId, setPeriodId] = useState("");
  const [myProgram, setMyProgram] = useState(null);
  // Lo que no se pudo cargar para armar el formulario; va arriba, aparte de los errores del envío.
  const [loadError, setLoadError] = useState(null);
  // Errores de la API al crear: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const { formRef, errorRef, focusError } = useErrorFocus();

  usePageTitle("Crear curso", [
    { label: "Inicio", to: "/inicio" },
    { label: "Cursos", to: "/cursos" },
    { label: "Nuevo" },
  ]);

  useEffect(() => {
    if (!isSuperadmin) {
      // El Admin de Carrera crea en la suya: se carga solo para mostrar su facultad.
      apiFetch(MY_PROGRAM_URL)
        .then(setMyProgram)
        .catch((err) => setLoadError(err.data?.detail ?? "No se pudo cargar tu carrera."));
      return;
    }
    Promise.all([apiFetch(UNIVERSITIES_URL), apiFetch(FACULTIES_URL), apiFetch(PROGRAMS_URL)])
      .then(([universitiesData, facultiesData, programsData]) => {
        setUniversities(universitiesData.filter((u) => u.is_active));
        setFaculties(facultiesData);
        setPrograms(programsData);
      })
      .catch(() => setLoadError("No se pudieron cargar las universidades y carreras."));
  }, [isSuperadmin]);

  useEffect(() => {
    // El Admin de Carrera recibe solo los de su universidad; el SuperAdmin, todos.
    apiFetch(PERIODS_URL)
      .then(setPeriods)
      .catch(() => setLoadError((current) => current ?? "No se pudieron cargar los períodos."));
  }, []);

  // Carreras activas de la universidad elegida. La API de carreras no trae la
  // universidad, así que se cruza con las facultades activas de esa universidad.
  const facultyIds = faculties
    .filter((f) => f.is_active && f.university.id === Number(universityId))
    .map((f) => f.id);
  const visiblePrograms = programs.filter((p) => p.is_active && facultyIds.includes(p.faculty.id));

  // Solo los períodos activos admiten secciones nuevas. El SuperAdmin ve los de la
  // universidad que eligió; el Admin de Carrera ya recibe los de la suya.
  const visiblePeriods = periods.filter(
    (p) => p.is_active && (!isSuperadmin || p.university.id === Number(universityId)),
  );
  const periodsDisabled = isSuperadmin && !universityId;

  // Facultad que se muestra (solo lectura): la de la carrera elegida o la del Admin de Carrera.
  const selectedProgram = isSuperadmin ? visiblePrograms.find((p) => p.id === Number(programId)) : myProgram;
  const facultyName = selectedProgram?.faculty?.name ?? "";

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      const body = {
        code: form.get("code"),
        name: form.get("name"),
        academic_period: form.get("academic_period"),
        section_count: form.get("section_count"),
        capacity: form.get("capacity"),
      };
      if (isSuperadmin) {
        body.program = form.get("program");
      }
      const course = await apiFetch(COURSES_URL, { method: "POST", body });
      navigate(`/cursos/${course.id}`, { state: { created: true } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo crear el curso." });
      setSending(false);
      focusError();
    }
  }

  return (
    <div className="sga-page">
      {loadError && <Notice tone="danger">{loadError}</Notice>}
      <form ref={formRef} onSubmit={handleSubmit}>
        <Card title="Datos del curso">
          <FormGrid>
            {isSuperadmin && (
              <Select
                id="university"
                label="Universidad"
                required
                value={universityId}
                onChange={(event) => {
                  setUniversityId(event.target.value);
                  setProgramId("");
                  setPeriodId("");
                }}
              >
                <option value="" disabled>
                  Selecciona una universidad
                </option>
                {universities?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            )}
            {isSuperadmin && (
              <Select
                id="program"
                name="program"
                label="Carrera"
                required
                value={programId}
                onChange={(event) => setProgramId(event.target.value)}
                disabled={!universityId}
                error={fieldError(errors, "program")}
              >
                <option value="" disabled>
                  {universityId && visiblePrograms.length === 0
                    ? "Esta universidad no tiene carreras activas"
                    : "Selecciona una carrera"}
                </option>
                {visiblePrograms.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.faculty.name} · {p.name}
                  </option>
                ))}
              </Select>
            )}
            <Field
              id="name"
              name="name"
              label="Nombre del curso"
              placeholder="Ej.: Taller de Proyectos de Ingeniería"
              required
              error={fieldError(errors, "name")}
            />
            <Field
              id="code"
              name="code"
              label="Sigla"
              placeholder="Ej.: ICC4204"
              maxLength={20}
              spellCheck={false}
              autoCapitalize="none"
              autoComplete="off"
              required
              error={fieldError(errors, "code")}
            />
            <Field
              id="faculty"
              label="Facultad"
              value={facultyName}
              placeholder="Se completa al elegir la carrera"
              readOnly
            />
            <Select
              id="academic_period"
              name="academic_period"
              label="Período"
              required
              value={periodId}
              onChange={(event) => setPeriodId(event.target.value)}
              disabled={periodsDisabled}
              error={fieldError(errors, "academic_period")}
            >
              <option value="" disabled>
                {!periodsDisabled && visiblePeriods.length === 0
                  ? "No hay períodos activos en la universidad"
                  : "Selecciona un período"}
              </option>
              {visiblePeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code}
                </option>
              ))}
            </Select>
            <Field
              id="section_count"
              name="section_count"
              label="Cantidad de secciones"
              type="number"
              min="1"
              max={MAX_SECTIONS}
              step="1"
              defaultValue="1"
              required
              error={fieldError(errors, "section_count")}
            />
            <Field
              id="capacity"
              name="capacity"
              label="Cupos por sección"
              type="number"
              min="1"
              max={MAX_CAPACITY}
              step="1"
              placeholder="Ej.: 45"
              required
              error={fieldError(errors, "capacity")}
            />
            {/* El bloque horario no está en el modelo de la sección ni en E2-11: se muestra
                bloqueado, como en el Figma, hasta que exista. */}
            <Field
              id="schedule"
              label="Bloque horario"
              placeholder="Disponible próximamente"
              disabled
              className="sga-field--span"
            />
          </FormGrid>
        </Card>
        {/* El error general del envío va junto a las acciones y recibe el foco si no hay uno de campo. */}
        {errors.detail && (
          <div ref={errorRef} tabIndex={-1} className="sga-academics-form-error">
            <FormError>{errors.detail}</FormError>
          </div>
        )}
        <PageActions>
          <Button type="submit" size="lg" pending={sending}>
            Crear curso
          </Button>
          <Button variant="secondary" size="lg" to="/cursos">
            Cancelar
          </Button>
        </PageActions>
      </form>
    </div>
  );
}
