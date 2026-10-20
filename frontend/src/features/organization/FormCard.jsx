import { useEffect, useRef } from "react";

import { Button, Card, FormError, FormGrid, PageActions } from "../../components/ui";

// Formulario de la feature (DESIGN.md §7, Figma J1-03): tarjeta «Datos de …» con los campos
// en dos columnas, el error general encima de las acciones y el par «Crear/Guardar» + «Cancelar».
//
// Cuando un envío termina sin salir de la pantalla (`sending` pasa de true a false), el foco va
// al primer campo con error o, si solo hay un error general, a ese mensaje. Así todas las
// pantallas que usan la tarjeta lo heredan sin repetir la lógica.
export default function FormCard({ title, onSubmit, error, submitLabel, sending, submitDisabled, cancelTo, children }) {
  const fieldsRef = useRef(null);
  const errorRef = useRef(null);
  const wasSending = useRef(sending);

  useEffect(() => {
    if (wasSending.current && !sending) {
      const invalid = fieldsRef.current?.querySelector('[aria-invalid="true"]');
      if (invalid) invalid.focus();
      else errorRef.current?.focus();
    }
    wasSending.current = sending;
  }, [sending]);

  return (
    <Card as="form" title={title} onSubmit={onSubmit}>
      <div className="sga-page__section" ref={fieldsRef}>
        <FormGrid>{children}</FormGrid>
        {error && (
          <div ref={errorRef} tabIndex={-1}>
            <FormError>{error}</FormError>
          </div>
        )}
      </div>
      <PageActions>
        <Button type="submit" size="lg" pending={sending} disabled={submitDisabled}>
          {submitLabel}
        </Button>
        <Button variant="secondary" size="lg" to={cancelTo}>
          Cancelar
        </Button>
      </PageActions>
    </Card>
  );
}
