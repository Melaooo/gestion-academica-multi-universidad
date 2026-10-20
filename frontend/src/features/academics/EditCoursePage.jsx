import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, Field, FormError, FormGrid, LoadingRows, Notice, PageActions } from "../../components/ui";
import { useErrorFocus } from "./focus";
import { fieldError } from "./PeriodForm";

import "./academics.css";

// Editar el nombre de un curso (E2-07), con el formulario de «03 Crear curso» del Figma (J1-03).
// La sigla, la facultad y la carrera se muestran pero no se editan. Al guardar vuelve al
// detalle con la nota `edited`, que muestra el aviso de que se editó.
export default function EditCoursePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const courseUrl = `/api/academics/courses/${id}/`;
  const detailPath = `/cursos/${id}`;
  const [course, setCourse] = useState(null);
  // Si el curso no se pudo cargar no hay formulario: el aviso va solo.
  const [loadError, setLoadError] = useState(null);
  // Errores de la API al guardar: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const { formRef, errorRef, focusError } = useErrorFocus();

  usePageTitle("Editar curso", [
    { label: "Inicio", to: "/inicio" },
    { label: "Cursos", to: "/cursos" },
    { label: course ? course.code : "…", to: detailPath },
    { label: "Editar" },
  ]);

  useEffect(() => {
    apiFetch(courseUrl)
      .then(setCourse)
      .catch((err) => setLoadError(err.status === 404 ? "El curso no existe." : "No se pudo cargar el curso."));
  }, [courseUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(courseUrl, { method: "PATCH", body: { name: form.get("name") } });
      navigate(detailPath, { state: { edited: true } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo editar el curso." });
      setSending(false);
      focusError();
    }
  }

  return (
    <div className="sga-page">
      {loadError && <Notice tone="danger">{loadError}</Notice>}
      {!course && !loadError && (
        <Card title="Datos del curso">
          <LoadingRows rows={2} columns={2} />
        </Card>
      )}
      {course && (
        <form ref={formRef} onSubmit={handleSubmit}>
          <Card title="Datos del curso">
            <FormGrid>
              <Field
                id="name"
                name="name"
                label="Nombre del curso"
                defaultValue={course.name}
                maxLength={200}
                required
                error={fieldError(errors, "name")}
              />
              <Field id="code" label="Sigla" value={course.code} readOnly spellCheck={false} autoCapitalize="none" />
              <Field id="faculty" label="Facultad" value={course.faculty.name} readOnly />
              <Field id="program" label="Carrera" value={course.program.name} readOnly />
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
              Guardar
            </Button>
            <Button variant="secondary" size="lg" to={detailPath}>
              Cancelar
            </Button>
          </PageActions>
        </form>
      )}
    </div>
  );
}
