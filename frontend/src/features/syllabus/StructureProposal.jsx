import { useCallback, useEffect, useState } from "react";

import { getStructure, saveStructure, submitStructure } from "./api";
import ConfirmBox from "./ConfirmBox";
import StructureEditor from "./StructureEditor";
import StructureSummary from "./StructureSummary";
import { errorsByKey, toContent, toForm } from "./structureForm";
import StructureView from "./StructureView";
import { EDITABLE_STATUSES } from "./statuses";

const NO_ERRORS = { units: {}, schedule: {} };

// Aviso de por qué la propuesta no se puede editar, según su estado.
const READ_ONLY_NOTICE = {
  in_review: "La propuesta está en revisión del Admin de Carrera. No se puede editar hasta que la resuelva.",
  approved: "Esta propuesta está aprobada: es la versión vigente de la sección.",
  superseded: "Esta propuesta fue reemplazada por una versión aprobada más reciente.",
};

// La propuesta de cronograma `id` del profesor (E3-04, E3-05, E3-06, E3-10 y E3-11): se edita y
// se envía mientras está en borrador o rechazada; en cualquier otro estado solo se consulta.
// `onSubmitted` avisa a la página después de enviarla, para actualizar el estado del curso.
export default function StructureProposal({ id, onSubmitted }) {
  const [structure, setStructure] = useState(null);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState(NO_ERRORS);
  const [message, setMessage] = useState(null);
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // Carga la propuesta y reinicia el editor con su contenido. Si falla, deja el detail de la API.
  const load = useCallback(
    () =>
      getStructure(id)
        .then((data) => {
          setStructure(data);
          setForm(toForm(data));
        })
        .catch((err) =>
          setErrors({ ...NO_ERRORS, detail: err.data?.detail ?? "No se pudo cargar la propuesta." }),
        ),
    [id],
  );

  useEffect(() => {
    load();
  }, [load]);

  // 400: errores junto a cada campo. 409: la propuesta cambió de estado (por ejemplo, ya la
  // enviaron), así que se muestra el detail y se vuelve a cargar, como pide el contrato.
  function handleError(err, fallback) {
    if (err.status === 400 && err.data) {
      setErrors(errorsByKey(err.data, form));
      return;
    }
    setErrors({ ...NO_ERRORS, detail: err.data?.detail ?? fallback });
    if (err.status === 409) load();
  }

  // Guarda el contenido del editor. Devuelve la propuesta guardada, o null si falló.
  async function save() {
    setErrors(NO_ERRORS);
    setMessage(null);
    try {
      const saved = await saveStructure(id, toContent(form));
      setStructure(saved);
      setForm(toForm(saved));
      return saved;
    } catch (err) {
      handleError(err, "No se pudo guardar la propuesta.");
      return null;
    }
  }

  async function handleSave() {
    setSending(true);
    if (await save()) setMessage("Borrador guardado.");
    setSending(false);
  }

  // Enviar guarda primero, para que se revise lo que el profesor ve en pantalla.
  async function handleSubmit() {
    setConfirming(false);
    setSending(true);
    if (await save()) {
      try {
        setStructure(await submitStructure(id));
        setMessage("Propuesta enviada a aprobación.");
        onSubmitted?.();
      } catch (err) {
        handleError(err, "No se pudo enviar la propuesta.");
      }
    }
    setSending(false);
  }

  const section = structure?.section;
  const editable = structure && section.is_active && EDITABLE_STATUSES.includes(structure.status);

  return (
    <>
      {errors.detail && <p className="org-error">{errors.detail}</p>}
      {message && <p className="syl-notice">{message}</p>}
      {structure === null && !errors.detail && <p className="org-empty">Cargando…</p>}
      {structure && (
        <>
          <StructureSummary structure={structure} />
          {structure.rejection_reason && (
            <div className="syl-rejection">
              <strong>{structure.status === "rejected" ? "Motivo del rechazo" : "Motivo del rechazo anterior"}</strong>
              {structure.rejection_reason}
            </div>
          )}
          {!section.is_active && (
            <p className="syl-notice">La sección está desactivada: puedes consultar la propuesta, pero no editarla ni enviarla.</p>
          )}
          {section.is_active && READ_ONLY_NOTICE[structure.status] && (
            <p className="syl-notice">{READ_ONLY_NOTICE[structure.status]}</p>
          )}
          {editable ? (
            <>
              <StructureEditor form={form} onChange={setForm} errors={errors} period={section.period} disabled={sending} />
              {confirming ? (
                <ConfirmBox
                  id="syl-confirm-structure"
                  text="¿Enviar la propuesta a aprobación? Se guardarán tus cambios y no podrás editarla mientras el Admin de Carrera la revisa."
                  confirmLabel="Sí, enviar"
                  onConfirm={handleSubmit}
                  onCancel={() => setConfirming(false)}
                />
              ) : (
                // Textos y orden del Figma (J2 · 02 Proponer syllabus): la acción principal va primero.
                <div className="org-actions">
                  <button className="org-btn-primary" type="button" disabled={sending} onClick={() => setConfirming(true)}>
                    Enviar a aprobación
                  </button>
                  <button className="org-btn-secondary" type="button" disabled={sending} onClick={handleSave}>
                    Guardar borrador
                  </button>
                </div>
              )}
            </>
          ) : (
            <StructureView structure={structure} />
          )}
        </>
      )}
    </>
  );
}
