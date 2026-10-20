import { useEffect, useRef, useState } from "react";

// Foco de un formulario en línea (dentro de una fila o bajo una tabla): al abrirse va a su primer
// campo (`fieldRef`) y, al cerrarse por guardar o cancelar, vuelve al botón que lo abrió (`openerRef`).
export function useInlineFocus(open) {
  const openerRef = useRef(null);
  const fieldRef = useRef(null);
  const wasOpen = useRef(open);

  useEffect(() => {
    if (open) {
      fieldRef.current?.focus();
    } else if (wasOpen.current) {
      openerRef.current?.focus();
    }
    wasOpen.current = open;
  }, [open]);

  return { openerRef, fieldRef };
}

// Foco al primer error después de un envío fallido: el primer campo con aria-invalid dentro de
// `formRef` o, si el error es solo general, el bloque de `errorRef` (con tabIndex={-1}).
// `focusError()` se llama en el catch del envío; el foco se mueve cuando el error ya se pintó.
export function useErrorFocus() {
  const formRef = useRef(null);
  const errorRef = useRef(null);
  const [failures, setFailures] = useState(0);

  useEffect(() => {
    if (failures === 0) return;
    const invalid = formRef.current?.querySelector('[aria-invalid="true"]');
    (invalid ?? errorRef.current)?.focus();
  }, [failures]);

  return { formRef, errorRef, focusError: () => setFailures((n) => n + 1) };
}

// Las listas de candidatos (inscribir, agregar, asignar) muestran a lo más estos; el buscador acota.
export const CANDIDATE_LIMIT = 50;

const NUMBER = new Intl.NumberFormat("es-CL");

// Aviso de que la lista de candidatos quedó recortada; nada si caben todos.
export function CandidatesCount({ total }) {
  if (total <= CANDIDATE_LIMIT) return null;
  return (
    <p className="sga-academics-count" role="status" aria-live="polite">
      Mostrando {NUMBER.format(CANDIDATE_LIMIT)} de {NUMBER.format(total)} · busca para acotar
    </p>
  );
}
