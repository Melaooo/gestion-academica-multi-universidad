import { useEffect, useState } from "react";
import { Navigate, useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import {
  Button,
  Card,
  ConfirmDialog,
  ErrorBlock,
  Field,
  FormError,
  focusFirstError,
  FormGrid,
  LoadingRows,
  PageActions,
  StatusChip,
} from "../../components/ui";
import RolesFieldset from "./RolesFieldset";

const BASE_ROLES = ["professor", "student"];
const SUPPORT_ROLES = ["teaching_assistant", "grader"];

// Edición de los datos y los roles generales de un usuario de la universidad (E1-27), y su
// desactivación o reactivación (E1-28). La API rechaza editar o reactivar usuarios de una
// universidad desactivada; su mensaje se muestra tal cual.
export default function EditUniversityUserPage() {
  const { session } = useOutletContext();
  const { university, roles: sessionRoles } = session.user;
  const { id } = useParams();
  const navigate = useNavigate();
  const userUrl = `/api/users/${id}/`;
  const isAdmin = sessionRoles.includes("university_admin");
  const [user, setUser] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  // Errores de la API al guardar: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  // Desactivar o reactivar la cuenta.
  const [confirming, setConfirming] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [statusError, setStatusError] = useState(null);

  usePageTitle("Editar usuario", [
    { label: "Inicio", to: "/inicio" },
    { label: "Usuarios", to: "/usuarios" },
    { label: "Editar usuario" },
  ]);

  useEffect(() => {
    if (!isAdmin) {
      return undefined;
    }
    let active = true;
    setLoadError(null);
    apiFetch(userUrl)
      .then((data) => {
        if (active) setUser(data);
      })
      .catch((err) => {
        if (active) setLoadError({ notFound: err.status === 404, message: err.status === 404 ? "El usuario no existe." : "No se pudo cargar el usuario." });
      });
    return () => {
      active = false;
    };
  }, [isAdmin, userUrl, attempt]);

  if (!isAdmin) {
    return <Navigate to="/inicio" replace />;
  }

  // Los ayudantes y correctores se ofrecen si la universidad los usa o si el usuario ya los tiene.
  const availableRoles = [...BASE_ROLES, ...SUPPORT_ROLES].filter(
    (role) => BASE_ROLES.includes(role) || university.uses_support_roles || user?.roles.includes(role),
  );
  const fieldError = (name) => errors[name]?.join(" ");

  async function handleSubmit(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSending(true);
    setErrors({});
    try {
      const updated = await apiFetch(userUrl, {
        method: "PATCH",
        body: {
          email: form.get("email"),
          full_name: form.get("full_name"),
          nationality: form.get("nationality"),
          rut: form.get("rut"),
          address: form.get("address"),
          roles: form.getAll("roles"),
        },
      });
      navigate("/usuarios", { state: { message: `Usuario actualizado: ${updated.full_name}.` } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo guardar el usuario." });
      setSending(false);
      requestAnimationFrame(() => focusFirstError(formElement));
    }
  }

  async function changeStatus() {
    const action = user.is_active ? "deactivate" : "activate";
    setChangingStatus(true);
    setStatusError(null);
    try {
      const updated = await apiFetch(`/api/users/${user.id}/${action}/`, { method: "POST" });
      setUser(updated);
      setConfirming(false);
    } catch (err) {
      setStatusError(err.data?.detail ?? "No se pudo cambiar el estado del usuario.");
    }
    setChangingStatus(false);
  }

  if (loadError || !user) {
    return (
      <div className="sga-page">
        <Card title="Datos del usuario">
          {loadError ? (
            <ErrorBlock message={loadError.message} onRetry={loadError.notFound ? undefined : () => setAttempt((n) => n + 1)} />
          ) : (
            <LoadingRows rows={3} columns={2} label="Cargando el usuario…" />
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="sga-page">
      <form onSubmit={handleSubmit}>
        <Card title="Datos del usuario" meta={user.email}>
          <FormGrid>
            <Field label="Nombre completo" name="full_name" defaultValue={user.full_name} required error={fieldError("full_name")} />
            <Field label="Correo" name="email" type="email" defaultValue={user.email} spellCheck={false} autoCapitalize="none" required error={fieldError("email")} />
            <Field label="Nacionalidad" name="nationality" defaultValue={user.nationality} required error={fieldError("nationality")} />
            <Field label="RUT" name="rut" defaultValue={user.rut} spellCheck={false} autoCapitalize="none" required error={fieldError("rut")} />
            <Field label="Dirección" name="address" defaultValue={user.address} required error={fieldError("address")} className="sga-field--span" />
            <RolesFieldset roles={availableRoles} checked={user.roles} error={fieldError("roles")} />
            {errors.detail && (
              <div className="sga-span">
                <FormError>{errors.detail}</FormError>
              </div>
            )}
          </FormGrid>
        </Card>
        <PageActions>
          <Button type="submit" size="lg" pending={sending}>
            Guardar cambios
          </Button>
          <Button variant="secondary" size="lg" to="/usuarios">
            Cancelar
          </Button>
        </PageActions>
      </form>

      <Card
        title="Estado de la cuenta"
        actions={
          user.is_active ? (
            <Button variant="danger" onClick={() => setConfirming(true)}>
              Desactivar usuario
            </Button>
          ) : (
            <Button variant="secondary" pending={changingStatus} onClick={changeStatus}>
              Reactivar usuario
            </Button>
          )
        }
      >
        <div className="sga-users-status">
          <StatusChip tone={user.is_active ? "success" : "neutral"}>{user.is_active ? "Activo" : "Desactivado"}</StatusChip>
          <p className="sga-users-status__text">
            {user.is_active
              ? "Puede iniciar sesión y recibir nuevas asignaciones."
              : "No puede iniciar sesión. Su perfil, sus roles y su historia académica se conservan."}
          </p>
        </div>
        {statusError && !confirming && (
          <div className="sga-users-status__error">
            <FormError>{statusError}</FormError>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={confirming}
        title={`¿Desactivar a ${user.full_name}?`}
        description="No podrá iniciar sesión ni recibir nuevas asignaciones. Su perfil, sus roles y su historia académica se conservan."
        confirmLabel="Desactivar usuario"
        tone="danger"
        pending={changingStatus}
        error={statusError}
        onConfirm={changeStatus}
        onCancel={() => {
          setConfirming(false);
          setStatusError(null);
        }}
      />
    </div>
  );
}
