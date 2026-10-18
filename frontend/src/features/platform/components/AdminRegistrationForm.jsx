import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import useSuperadminApi from "../hooks/useSuperadminApi";
import { adminError, fieldMessage } from "./adminErrors";
import { Alert, Button, Field, Icon, PageHeader, PasswordField, StatusBadge } from "./ui";

export default function AdminRegistrationForm({ university }) {
  const { request, isActive } = useSuperadminApi();
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(null);
  const inFlight = useRef(false);
  const summary = useRef(null);
  const success = useRef(null);
  const back = `/superadmin/universidades/${university.id}`;

  useEffect(() => { if (errors.detail) summary.current?.focus(); }, [errors]);
  useEffect(() => { if (saved) success.current?.focus(); }, [saved]);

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
        method: "POST", body: { email, password: form.get("password") },
      });
      element.reset();
      setSaved({ email: account.email });
    } catch (error) {
      if (!isActive()) return;
      const data = error.data ?? {};
      setErrors({ ...data, detail: fieldMessage(data.non_field_errors || data.__all__) || adminError(error,
        Object.keys(data).length ? "Revisa los campos indicados para continuar." : undefined) });
    } finally {
      inFlight.current = false;
      if (isActive()) setPending(false);
    }
  }

  if (saved) return (
    <section className="sa-saved bo-form-card bo-saved">
      <span className="sa-success-icon"><Icon name="check" /></span>
      <h1 ref={success} tabIndex={-1}>Administrador registrado</h1>
      <p role="status">La cuenta se registró correctamente en {university.name}.</p>
      <dl className="sa-saved-details"><div><dt>Correo institucional</dt><dd>{saved.email}</dd></div><div><dt>Universidad</dt><dd>{university.name}</dd></div></dl>
      <p>La persona podrá iniciar sesión con la contraseña inicial que definiste. Compártela por un medio seguro.</p>
      <Link className="bo-btn bo-btn--primary" to={back}>Volver al detalle</Link>
    </section>
  );

  return (<>
    <PageHeader eyebrow="Administradores institucionales" title="Registrar administrador">Crea una cuenta para administrar {university.name}.</PageHeader>
    <div className="bo-form-layout">
      <form className="sa-editor bo-form bo-form-card" aria-label="Registrar administrador" aria-busy={pending} onSubmit={handleSubmit}>
        <div className="bo-destination"><div><span className="bo-help">Universidad de destino</span><strong>{university.name}</strong><span>{university.domain}</span></div><StatusBadge active={university.is_active} /></div>
        <div className="bo-form-heading"><h2>Datos de acceso</h2><p>Ambos campos son obligatorios.</p></div>
        {errors.detail && <div ref={summary} tabIndex={-1}><Alert title="No se pudo registrar la cuenta">{errors.detail}</Alert></div>}
        <Field label="Correo institucional" name="email" type="email" required maxLength={254} readOnly={pending}
          autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={`nombre@${university.domain}`}
          hint={`Obligatorio. Debe pertenecer al dominio ${university.domain}.`} error={fieldMessage(errors.email)} />
        <PasswordField label="Contraseña inicial" name="password" type="password" required autoComplete="new-password" readOnly={pending}
          hint="Obligatoria. El servidor comprobará su seguridad al registrar la cuenta. Compártela por un medio seguro."
          error={fieldMessage(errors.password)} />
        {errors.role && <Alert>{fieldMessage(errors.role)}</Alert>}
        <div className="bo-form-actions">
          {pending ? <Button variant="quiet" disabled>Cancelar</Button> : <Link className="bo-btn bo-btn--soft" to={back}>Cancelar</Link>}
          <Button type="submit" pending={pending}>{pending ? "Registrando…" : "Registrar administrador"}</Button>
        </div>
        {pending && <p className="sa-field-hint" role="status">Registrando la cuenta…</p>}
      </form>
      <aside className="bo-guide" aria-label="Universidad de la cuenta">
        <p className="sa-eyebrow">Universidad de destino</p><h2>{university.name}</h2><p>{university.domain}</p>
        <div className="bo-guide__item"><strong>Acceso institucional</strong><p>La cuenta recibirá el rol de administrador de esta universidad. Su correo debe usar el dominio institucional exacto.</p></div>
        <p>La contraseña no se mostrará en el listado ni en la confirmación de registro.</p>
      </aside>
    </div>
  </>);
}
