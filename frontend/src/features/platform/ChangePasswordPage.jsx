import { useState } from "react";
import { useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, FormError, Notice, PageActions, PasswordField, focusFirstError } from "../../components/ui";
import { isDirectorio } from "./session";
import "./platform.css";

const errorText = (value) => (Array.isArray(value) ? value.join(" ") : value);

// Cambio de la contraseña propia (E1-29). Está en el área de la cuenta (AccountArea): entran
// los usuarios institucionales y el Directorio, y el SuperAdmin no llega aquí; la API también
// lo rechaza. La sesión sigue abierta después.
export default function ChangePasswordPage() {
  const { session } = useOutletContext();
  // El Directorio no tiene /inicio: vuelve a su resumen.
  const home = isDirectorio(session) ? "/directorio" : "/inicio";
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const [changed, setChanged] = useState(false);
  usePageTitle("Cambiar mi contraseña", [{ label: "Inicio", to: home }, { label: "Cambiar mi contraseña" }]);

  async function handleSubmit(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSending(true);
    setErrors({});
    setChanged(false);
    try {
      await apiFetch("/api/accounts/password/", {
        method: "POST",
        body: {
          current_password: form.get("current_password"),
          new_password: form.get("new_password"),
          new_password_confirmation: form.get("new_password_confirmation"),
        },
      });
      formElement.reset();
      setChanged(true);
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo cambiar la contraseña. Intenta de nuevo." });
      requestAnimationFrame(() => focusFirstError(formElement));
    }
    setSending(false);
  }

  return (
    <div className="sga-page">
      {changed && (
        <Notice tone="success" title="Contraseña cambiada">
          Desde ahora inicias sesión con la nueva contraseña. Tus otras sesiones abiertas se cerraron.
        </Notice>
      )}
      <form onSubmit={handleSubmit} aria-label="Cambiar mi contraseña">
        <Card title="Datos de la contraseña" meta="La anterior deja de servir al guardar.">
          <div className="sga-platform-form sga-platform-password">
            <PasswordField
              label="Contraseña actual"
              name="current_password"
              autoComplete="current-password"
              required
              readOnly={sending}
              error={errorText(errors.current_password)}
            />
            <PasswordField
              label="Nueva contraseña"
              name="new_password"
              autoComplete="new-password"
              required
              readOnly={sending}
              hint="Al menos 8 caracteres, que no sean solo números ni una contraseña común o parecida a tu correo."
              error={errorText(errors.new_password)}
            />
            <PasswordField
              label="Confirmar nueva contraseña"
              name="new_password_confirmation"
              autoComplete="new-password"
              required
              readOnly={sending}
              error={errorText(errors.new_password_confirmation)}
            />
            <FormError>{errorText(errors.detail)}</FormError>
          </div>
          <PageActions>
            <Button type="submit" size="lg" pending={sending}>
              Cambiar contraseña
            </Button>
            <Button variant="secondary" size="lg" to={home}>
              Cancelar
            </Button>
          </PageActions>
        </Card>
      </form>
    </div>
  );
}
