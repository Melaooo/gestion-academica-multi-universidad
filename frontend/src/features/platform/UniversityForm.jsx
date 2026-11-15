import { useId, useRef, useState } from "react";

import { apiFetch } from "../../api/client";
import { Button, ConfirmDialog, Field, FormError, FormGrid, PageActions, Toggle, focusFirstError } from "../../components/ui";
import PaletteField from "./PaletteField";
import "./platform.css";

const errorText = (value) => (Array.isArray(value) ? value.join(" ") : value);

// Formulario para editar una universidad: nombre y dominio (E1-05), roles de apoyo (E1-09),
// asistencia mínima (E7-03) y paleta de colores (E1-30). Lo usa el Admin de Universidad;
// SuperAdmin usa UniversityEditor.
// onSaved recibe la universidad guardada.
export default function UniversityForm({ university, onSaved, cancelTo }) {
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const [usesSupportRoles, setUsesSupportRoles] = useState(Boolean(university.uses_support_roles));
  // Cambio de dominio pendiente de confirmar: los datos del formulario (readForm) o null.
  const [pendingDomain, setPendingDomain] = useState(null);
  const formRef = useRef(null);
  const supportErrorId = useId();

  function readForm(formElement) {
    const form = new FormData(formElement);
    return {
      name: form.get("name"),
      domain: form.get("domain").trim().toLowerCase(),
      uses_support_roles: form.get("uses_support_roles") === "on",
      min_attendance: Number(form.get("min_attendance")),
      palette: form.get("palette"),
    };
  }

  async function save(body) {
    setSending(true);
    setErrors({});
    try {
      const saved = await apiFetch(`/api/institutions/universities/${university.id}/`, { method: "PATCH", body });
      onSaved(saved);
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudieron guardar los cambios." });
      requestAnimationFrame(() => focusFirstError(formRef.current));
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    const body = readForm(event.currentTarget);
    // Al cambiar el dominio cambia el correo de todos los usuarios de la universidad.
    if (body.domain !== university.domain) {
      setPendingDomain(body);
      return;
    }
    save(body);
  }

  const supportError = errorText(errors.uses_support_roles);

  return (
    <form ref={formRef} className="sga-platform-form" onSubmit={handleSubmit} aria-label="Datos de la universidad">
      <FormGrid>
        <Field label="Nombre" name="name" defaultValue={university.name} required error={errorText(errors.name)} />
        <Field
          label="Dominio institucional"
          name="domain"
          defaultValue={university.domain}
          spellCheck={false}
          autoCapitalize="none"
          required
          error={errorText(errors.domain)}
        />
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
          hint="Entre 0 y 100. La auditoría del curso marca a los alumnos con menos asistencia (E7-03)."
          error={errorText(errors.min_attendance)}
        />
      </FormGrid>
      <Toggle
        name="uses_support_roles"
        label="Usa ayudantes y correctores"
        description="Si se desactiva, no se pueden asignar nuevos ayudantes ni correctores en sus secciones."
        checked={usesSupportRoles}
        onChange={setUsesSupportRoles}
        aria-invalid={supportError ? true : undefined}
        aria-describedby={supportError ? supportErrorId : undefined}
      />
      {supportError && (
        <p className="sga-field__error" role="alert" id={supportErrorId}>
          {supportError}
        </p>
      )}
      <PaletteField defaultValue={university.palette} error={errorText(errors.palette)} />
      <FormError>{errorText(errors.detail)}</FormError>
      <PageActions>
        <Button type="submit" size="lg" pending={sending}>
          Guardar
        </Button>
        {cancelTo && (
          <Button variant="secondary" size="lg" to={cancelTo}>
            Cancelar
          </Button>
        )}
      </PageActions>
      <ConfirmDialog
        open={pendingDomain !== null}
        title={`¿Cambiar el dominio de ${university.name}?`}
        description={
          pendingDomain
            ? `Todos los usuarios pasarán a iniciar sesión con un correo @${pendingDomain.domain}, con la misma parte antes del arroba.`
            : ""
        }
        confirmLabel="Cambiar dominio y guardar"
        pending={sending}
        onConfirm={async () => {
          const body = pendingDomain;
          setPendingDomain(null);
          await save(body);
        }}
        onCancel={() => setPendingDomain(null)}
      />
    </form>
  );
}
