import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import useSuperadminApi from "../hooks/useSuperadminApi";
import ConfirmDialog from "./ConfirmDialog";
import { Alert, Button, Field, Icon } from "./ui";

import { adminError, fieldMessage } from "./adminErrors";

// Compartido solo por alta y edición SuperAdmin. El formulario institucional no cambia.
export default function UniversityEditor({ university, onSaved }) {
  const { request, isActive } = useSuperadminApi();
  const editing = Boolean(university);
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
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
      const saved = await request(
        editing ? `/api/institutions/universities/${university.id}/` : "/api/institutions/universities/",
        { method: editing ? "PATCH" : "POST", body },
      );
      setConfirmation(null);
      onSaved(saved);
    } catch (error) {
      if (!isActive()) return;
      const data = error.data ?? {};
      setErrors({
        ...data,
        detail: fieldMessage(data.non_field_errors || data.__all__) || adminError(error,
          Object.keys(data).length ? "Revisa los campos indicados para continuar." : "No se pudieron guardar los datos. Comprueba tu conexión e intenta nuevamente."),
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
    };
    if (editing) body.uses_support_roles = form.get("uses_support_roles") === "on";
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

  return (
    <div className="bo-form-layout">
      <form className="sa-editor bo-form bo-form-card" onSubmit={handleSubmit} aria-label={editing ? "Editar universidad" : "Registrar universidad"} aria-busy={pending}>
        <div className="bo-form-heading">
          <h2>Datos de la universidad</h2>
          <p>Nombre y dominio institucional son obligatorios.</p>
        </div>
        {errors.detail && (
          <div ref={errorSummary} tabIndex={-1}>
            <Alert title="No se pudieron guardar los cambios">{errors.detail}</Alert>
          </div>
        )}
        <Field
          label="Nombre" name="name" defaultValue={university?.name ?? ""}
          required maxLength={200} readOnly={pending}
          hint="Obligatorio. Usa el nombre con el que identificarás a la institución."
          error={fieldMessage(errors.name)}
        />
        <Field
          label="Dominio institucional" name="domain" defaultValue={university?.domain ?? ""}
          required maxLength={253} readOnly={pending} autoCapitalize="none" spellCheck={false}
          hint="Obligatorio. Por ejemplo, uandes.cl. No incluyas @, https:// ni rutas."
          error={fieldMessage(errors.domain)}
        />
        {editing && <div className="bo-alert bo-alert--warning" role="note"><Icon name="warning" className="bo-alert__icon" /><div><strong className="bo-alert__title">Cambio con alcance institucional</strong>Modificar el dominio cambiará los correos de sus usuarios. Te pediremos confirmación antes de guardar.</div></div>}
        {editing && (
          <fieldset className="bo-support-setting" disabled={pending}>
            <legend>Roles de apoyo</legend>
            <label className="bo-switch-label">
              <input name="uses_support_roles" type="checkbox" defaultChecked={university.uses_support_roles}
                aria-describedby="sa-support-help" aria-invalid={errors.uses_support_roles ? true : undefined} />
              Usa ayudantes y correctores
            </label>
            <p id="sa-support-help" className="sa-field-hint">
              Permite o impide nuevas asignaciones de ayudantes y correctores cuando esa función esté disponible.
              {errors.uses_support_roles && <span className="sa-field-error"> {fieldMessage(errors.uses_support_roles)}</span>}
            </p>
          </fieldset>
        )}
        <div className="bo-form-actions">
          {pending ? <Button variant="quiet" disabled>Cancelar</Button> : <Link className="bo-btn bo-btn--soft" to="/superadmin/universidades">Cancelar</Link>}
          <Button type="submit" pending={pending}>{pending ? "Guardando…" : editing ? "Guardar cambios" : "Registrar universidad"}</Button>
        </div>
        {pending && <p className="sa-field-hint" role="status">Guardando los datos de la universidad…</p>}
      </form>
      <aside className="bo-guide" aria-label="Información sobre los datos de la universidad">
        <p className="sa-eyebrow">Antes de guardar</p>
        <h2>{editing ? "Un cambio con alcance institucional" : "El primer paso para una nueva institución"}</h2>
        <p>{editing
          ? "El nombre identifica a la universidad en la plataforma. El dominio determina el correo con el que acceden sus usuarios."
          : "La universidad se registrará como activa. Después podrás registrar a sus administradores desde el detalle de la institución."}</p>
        <div className="bo-guide__item">
          <strong>{editing ? "Si cambias el dominio" : "Un dominio por universidad"}</strong>
          <p>{editing
            ? "Todos sus usuarios pasarán a utilizar el nuevo dominio en su correo de acceso. Te pediremos confirmación antes de aplicar el cambio."
            : "El dominio debe ser único, incluso si otra universidad que lo utiliza está desactivada."}</p>
        </div>
      </aside>
      {confirmation && (
        <ConfirmDialog key={`domain-${university.id}`} title="¿Cambiar el dominio institucional?" confirmLabel="Cambiar dominio y guardar"
          pending={pending} onCancel={() => setConfirmation(null)} onConfirm={() => save(confirmation)}>
          <p>Todos los usuarios de <strong>{university.name}</strong> pasarán a iniciar sesión con un correo <strong>@{confirmation.domain}</strong>, conservando la parte anterior al arroba.</p>
          <p>Dominio actual: <strong>{university.domain}</strong>. También se guardarán los demás cambios del formulario.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
