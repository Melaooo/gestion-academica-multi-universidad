import { useEffect, useRef, useState } from "react";

import { Button, Card, DataTable, Field, FormGrid, Notice, PageActions, PasswordField, StatusChip } from "../../../components/ui";
import useSuperadminApi from "../hooks/useSuperadminApi";
import { adminError, fieldMessage } from "./adminErrors";

const SUMMARY_COLUMNS = [
  { key: "field", label: "Campo", width: "40%", header: true },
  { key: "value", label: "Valor" },
];

// Registro de un Admin de Universidad (E1-06). La contraseña inicial viaja tal cual se escribió
// y no se vuelve a mostrar.
export default function AdminRegistrationForm({ university }) {
  const { request, isActive } = useSuperadminApi();
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(null);
  const inFlight = useRef(false);
  const summary = useRef(null);
  const success = useRef(null);
  const back = `/superadmin/universidades/${university.id}`;

  useEffect(() => {
    if (errors.detail) summary.current?.focus();
  }, [errors]);
  useEffect(() => {
    if (saved) success.current?.focus();
  }, [saved]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    const email = form.get("email").trim().toLowerCase();
    if (!email.includes("@") || email.split("@").at(-1) !== university.domain.toLowerCase()) {
      setErrors({ detail: "Revisa el correo institucional.", email: `El correo debe ser del dominio ${university.domain}.` });
      return;
    }
    inFlight.current = true;
    setPending(true);
    setErrors({});
    try {
      const account = await request(`/api/institutions/universities/${university.id}/admins/`, {
        method: "POST",
        body: { email, password: form.get("password") },
      });
      element.reset();
      setSaved({ email: account.email });
    } catch (error) {
      if (!isActive()) return;
      const data = error.data ?? {};
      setErrors({
        ...data,
        detail:
          fieldMessage(data.non_field_errors || data.__all__) ||
          adminError(error, Object.keys(data).length ? "Revisa los campos indicados para continuar." : undefined),
      });
    } finally {
      inFlight.current = false;
      if (isActive()) setPending(false);
    }
  }

  if (saved) {
    return (
      <>
        <Notice tone="success">
          <h2 ref={success} tabIndex={-1} className="sga-platform-focus-title">
            Administrador registrado
          </h2>
          <p>La cuenta se registró correctamente en {university.name}.</p>
        </Notice>
        <Card title="Resumen" flush>
          <DataTable
            columns={SUMMARY_COLUMNS}
            rows={[
              { id: "email", field: "Correo institucional", value: saved.email },
              { id: "university", field: "Universidad", value: university.name },
            ]}
            caption="Cuenta registrada"
          />
        </Card>
        <p className="sga-meta">La persona podrá iniciar sesión con la contraseña inicial que definiste. Compártela por un medio seguro.</p>
        <PageActions>
          <Button size="lg" to={back}>
            Volver al detalle
          </Button>
        </PageActions>
      </>
    );
  }

  return (
    <>
      <Card title={university.name} meta={university.domain} actions={<StatusChip tone="success">Activa</StatusChip>}>
        <p className="sga-muted">
          La cuenta recibirá el rol de administrador de esta universidad. Su correo debe usar el dominio institucional exacto. La contraseña no se
          mostrará en el listado ni en la confirmación de registro.
        </p>
      </Card>

      <Card title="Datos de acceso" meta="Ambos campos son obligatorios.">
        <form className="sga-platform-form" aria-label="Registrar administrador" aria-busy={pending} onSubmit={handleSubmit}>
          {errors.detail && (
            <div ref={summary} tabIndex={-1}>
              <Notice tone="danger" title="No se pudo registrar la cuenta">
                {errors.detail}
              </Notice>
            </div>
          )}
          <FormGrid>
            <Field
              label="Correo institucional"
              name="email"
              type="email"
              required
              maxLength={254}
              readOnly={pending}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              hint={`Obligatorio. Debe pertenecer al dominio ${university.domain}, por ejemplo nombre@${university.domain}.`}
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
          </FormGrid>
          {errors.role && <Notice tone="danger">{fieldMessage(errors.role)}</Notice>}
          <PageActions>
            <Button type="submit" size="lg" pending={pending}>
              {pending ? "Registrando…" : "Registrar administrador"}
            </Button>
            {pending ? (
              <Button variant="secondary" size="lg" disabled>
                Cancelar
              </Button>
            ) : (
              <Button variant="secondary" size="lg" to={back}>
                Cancelar
              </Button>
            )}
          </PageActions>
          {pending && (
            <p className="sga-sr-only" role="status">
              Registrando la cuenta…
            </p>
          )}
        </form>
      </Card>
    </>
  );
}
