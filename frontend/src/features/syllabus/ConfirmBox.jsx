// Confirmación dentro de la página, en vez de window.confirm, que algunos navegadores
// integrados bloquean sin mostrar nada (siempre responde "no").
export default function ConfirmBox({ id, text, confirmLabel, onConfirm, onCancel, disabled = false }) {
  return (
    <div className="syl-confirm" role="alertdialog" aria-labelledby={id}>
      <p id={id}>{text}</p>
      <div className="org-actions">
        <button className="org-btn-primary" type="button" disabled={disabled} onClick={onConfirm}>
          {confirmLabel}
        </button>
        <button className="org-btn-secondary" type="button" disabled={disabled} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
