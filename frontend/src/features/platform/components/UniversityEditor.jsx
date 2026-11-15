import { useEffect, useRef, useState } from "react";

import { Button, Card, Field, FormGrid, Notice, PageActions, Toggle } from "../../../components/ui";
import useSuperadminApi from "../hooks/useSuperadminApi";
import PaletteField from "../PaletteField";
import { adminError, fieldMessage } from "./adminErrors";
import ConfirmDialog from "./ConfirmDialog";

const SUPPORT_ERROR_ID = "university-support-error";

// Formulario de alta y edición de una universidad para el SuperAdmin (E1-03 y E1-05), con su
// paleta de colores (E1-30). El Admin de Universidad usa UniversityForm.
export default function UniversityEditor({ university, onSaved }) {
  const { request, isActive } = useSuperadminApi();
  const editing = Boolean(university);
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [usesSupportRoles, setUsesSupportRoles] = useState(Boolean(university?.uses_support_roles));
  const inFlight = useRef(false);
  const errorSummary = useRef(null);

  useEffect(() => {
    if (Object.keys(errors).length && !confirmation) errorSummary.current?.focus();
  }, [errors, confirmation]);

  async function save(body) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setErrors({});
    try {
      const saved = await request(editing ? `/api/institutions/universities/${university.id}/` : "/api/institutions/universities/", {
        method: editing ? "PATCH" : "POST",
        body,
      });
      setConfirmation(null);
      onSaved(saved);
    } catch (error) {
      if (!isActive()) return;
      const data = error.data ?? {};
      setErrors({
        ...data,
        detail:
          fieldMessage(data.non_field_errors || data.__all__) ||
          adminError(
            error,
            Object.keys(data).length
              ? "Revisa los campos indicados para continuar."
              : "No se pudieron guardar los datos. Comprueba tu conexión e intenta nuevamente.",
          ),
      });
      // Los errores de campo se muestran en el formulario para poder corregirlos.
      setConfirmation(null);
    } finally {
      inFlight.current = false;
      if (isActive()) setPending(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (inFlight.current || confirmation) return;
    const form = new FormData(event.currentTarget);
    const body = {
      name: form.get("name").trim(),
      domain: form.get("domain").trim().toLowerCase(),
      palette: form.get("palette"),
    };
    if (editing) {
      body.uses_support_roles = form.get("uses_support_roles") === "on";
      body.min_attendance = Number(form.get("min_attendance"));
    }
    const invalid = {};
    if (!body.name) invalid.name = "Escribe el nombre de la universidad.";
    if (!body.domain) invalid.domain = "Escribe el dominio institucional.";
    if (Object.keys(invalid).length) {
      setErrors({ ...invalid, detail: "Completa los campos obligatorios." });
      return;
    }
    setErrors({});
    if (editing && body.domain !== university.domain) setConfirmation(body);
    else save(body);
  }

  const supportError = fieldMessage(errors.uses_support_roles);

  return (
    <>
      {editing ? (
        <Notice tone="warning" title="Cambio con alcance institucional">
          Modificar el dominio cambiará los correos de todos sus usuarios. Te pediremos confirmación antes de guardar.
        </Notice>
      ) : (
        <Notice tone="info">
          La universidad se registrará como activa. Después podrás registrar a sus administradores desde su ficha. El dominio debe ser único,
          incluso si otra universidad que lo utiliza está desactivada.
        </Notice>
      )}

      <Card title="Datos de la universidad" meta="Nombre y dominio institucional son obligatorios.">
        <form className="sga-platform-form" onSubmit={handleSubmit} aria-label={editing ? "Editar universidad" : "Registrar universidad"} aria-busy={pending}>
          {errors.detail && (
            <div ref={errorSummary} tabIndex={-1}>
              <Notice tone="danger" title="No se pudieron guardar los cambios">
                {errors.detail}
              </Notice>
            </div>
          )}
          <FormGrid>
            <Field
              label="Nombre"
              name="name"
              defaultValue={university?.name ?? ""}
              required
              maxLength={200}
              readOnly={pending}
              hint="Obligatorio. Usa el nombre con el que identificarás a la institución."
              error={fieldMessage(errors.name)}
            />
            <Field
              label="Dominio institucional"
              name="domain"
              defaultValue={university?.domain ?? ""}
              required
              maxLength={253}
              readOnly={pending}
              autoCapitalize="none"
              spellCheck={false}
              hint="Obligatorio. Por ejemplo, uandes.cl. No incluyas @, https:// ni rutas."
              error={fieldMessage(errors.domain)}
            />
          </FormGrid>
          {editing && (
            <>
              <Field
                label="Asistencia mínima (%)"
                name="min_attendance"
                type="number"
                min={0}
                max={100}
                step={1}
                inputMode="numeric"
                defaultValue={university.min_attendance ?? 70}
                required
                readOnly={pending}
                hint="Entre 0 y 100. La auditoría del curso marca a los alumnos con menos asistencia (E7-03)."
                error={fieldMessage(errors.min_attendance)}
              />
              <Toggle
                name="uses_support_roles"
                label="Usa ayudantes y correctores"
                description="Permite o impide nuevas asignaciones de ayudantes y correctores en sus secciones."
                checked={usesSupportRoles}
                onChange={setUsesSupportRoles}
                disabled={pending}
                aria-invalid={supportError ? true : undefined}
                aria-describedby={supportError ? SUPPORT_ERROR_ID : undefined}
              />
              {supportError && (
                <p className="sga-field__error" id={SUPPORT_ERROR_ID}>
                  {supportError}
                </p>
              )}
            </>
          )}
          <PaletteField defaultValue={university?.palette} disabled={pending} error={fieldMessage(errors.palette)} />
          <PageActions>
            <Button type="submit" size="lg" pending={pending}>
              {pending ? "Guardando…" : editing ? "Guardar cambios" : "Registrar universidad"}
            </Button>
            {pending ? (
              <Button variant="secondary" size="lg" disabled>
                Cancelar
              </Button>
            ) : (
              <Button variant="secondary" size="lg" to="/superadmin/universidades">
                Cancelar
              </Button>
            )}
          </PageActions>
          {pending && (
            <p className="sga-sr-only" role="status">
              Guardando los datos de la universidad…
            </p>
          )}
        </form>
      </Card>

      {confirmation && (
        <ConfirmDialog
          key={`domain-${university.id}`}
          title="¿Cambiar el dominio institucional?"
          confirmLabel="Cambiar dominio y guardar"
          pending={pending}
          onCancel={() => setConfirmation(null)}
          onConfirm={() => save(confirmation)}
        >
          <p>
            Todos los usuarios de <strong>{university.name}</strong> pasarán a iniciar sesión con un correo <strong>@{confirmation.domain}</strong>,
            conservando la parte anterior al arroba.
          </p>
          <p>
            Dominio actual: <strong>{university.domain}</strong>. También se guardarán los demás cambios del formulario.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
