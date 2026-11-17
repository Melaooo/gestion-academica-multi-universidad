import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button, Card, Field, FormGrid, Notice, PageActions, PasswordField } from "../../../components/ui";
import useSuperadminApi from "../hooks/useSuperadminApi";
import { adminError, fieldMessage } from "./adminErrors";
import DirectorioUniversitiesField from "./DirectorioUniversitiesField";

export const DIRECTORIO_LIST = "/superadmin/directorio";
const UNIVERSITIES_REQUIRED = "Elige al menos una universidad.";
const REVIEW_FIELDS = "Revisa los campos indicados para continuar.";

// Registro (sin `account`) o edición de una cuenta del Directorio. Al registrar se piden el
// correo, la contraseña inicial y las universidades; al editar, solo las universidades. Al
// guardar vuelve a la lista con un aviso.
export default function DirectorioForm({ universities, account }) {
  const navigate = useNavigate();
  const { request, isActive } = useSuperadminApi();
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const summary = useRef(null);
  const editing = Boolean(account);

  useEffect(() => {
    if (errors.detail) summary.current?.focus();
  }, [errors]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    const form = new FormData(event.currentTarget);
    const selected = form.getAll("universities").map(Number);
    if (selected.length === 0) {
      setErrors({ detail: REVIEW_FIELDS, universities: UNIVERSITIES_REQUIRED });
      return;
    }
    const body = editing
      ? { universities: selected }
      : { email: form.get("email").trim().toLowerCase(), password: form.get("password"), universities: selected };
    inFlight.current = true;
    setPending(true);
    setErrors({});
    try {
      const saved = await request(editing ? `/api/accounts/directorio/${account.id}/` : "/api/accounts/directorio/", {
        method: editing ? "PATCH" : "POST",
        body,
      });
      const message = editing ? `${saved.email}: universidades actualizadas.` : `Directorio registrado: ${saved.email}.`;
      navigate(DIRECTORIO_LIST, { state: { message } });
    } catch (error) {
      if (!isActive()) return;
      const data = error.data ?? {};
      setErrors({
        ...data,
        detail: fieldMessage(data.non_field_errors) || adminError(error, Object.keys(data).length ? REVIEW_FIELDS : undefined),
      });
    } finally {
      inFlight.current = false;
      if (isActive()) setPending(false);
    }
  }

  const action = editing ? "Guardar cambios" : "Registrar Directorio";
  return (
    <Card title={editing ? account.email : "Datos de acceso"} meta={editing ? "Solo cambian las universidades." : "Todos los campos son obligatorios."}>
      <form className="sga-platform-form" aria-label={editing ? "Editar Directorio" : "Registrar Directorio"} aria-busy={pending} onSubmit={handleSubmit}>
        {errors.detail && (
          <div ref={summary} tabIndex={-1}>
            <Notice tone="danger" title={editing ? "No se pudieron guardar los cambios" : "No se pudo registrar la cuenta"}>
              {errors.detail}
            </Notice>
          </div>
        )}
        <FormGrid>
          {!editing && (
            <>
              <Field
                label="Correo"
                name="email"
                type="email"
                required
                maxLength={254}
                readOnly={pending}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                hint="Obligatorio. Puede ser de cualquier dominio: el Directorio no pertenece a una universidad."
                error={fieldMessage(errors.email)}
              />
              <PasswordField
                label="Contraseña inicial"
                name="password"
                required
                autoComplete="new-password"
                readOnly={pending}
                hint="Obligatoria. El servidor comprobará su seguridad al registrar la cuenta. Compártela por un medio seguro."
                error={fieldMessage(errors.password)}
              />
            </>
          )}
          <DirectorioUniversitiesField
            universities={universities}
            checked={account?.universities.map((university) => university.id)}
            error={fieldMessage(errors.universities)}
          />
        </FormGrid>
        {errors.role && <Notice tone="danger">{fieldMessage(errors.role)}</Notice>}
        <PageActions>
          <Button type="submit" size="lg" pending={pending}>
            {pending ? "Guardando…" : action}
          </Button>
          {pending ? (
            <Button variant="secondary" size="lg" disabled>
              Cancelar
            </Button>
          ) : (
            <Button variant="secondary" size="lg" to={DIRECTORIO_LIST}>
              Cancelar
            </Button>
          )}
        </PageActions>
        {pending && (
          <p className="sga-sr-only" role="status">
            Guardando la cuenta…
          </p>
        )}
      </form>
    </Card>
  );
}
