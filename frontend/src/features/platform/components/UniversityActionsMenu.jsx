import { useEffect, useId, useRef, useState } from "react";
import { Button, Icon } from "./ui";

export default function UniversityActionsMenu({ university, pending, onSelect }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const menu = useRef(null);
  const id = useId();
  const focusLast = useRef(false);
  const items = university.is_active
    ? [{ action: "deactivate", label: "Desactivar universidad", hint: "Conserva sus datos y bloquea el acceso.", icon: "warning" }]
    : [{ action: "activate", label: "Reactivar universidad", hint: "Permite el acceso de las cuentas activas.", icon: "check" },
      { action: "remove", label: "Eliminar universidad", hint: "Solo sin información asociada. Es irreversible.", icon: "trash", danger: true }];
  function close() { setOpen(false); trigger.current?.focus(); }
  useEffect(() => {
    if (open) {
      const controls = menu.current?.querySelectorAll('[role="menuitem"]');
      controls?.[focusLast.current ? controls.length - 1 : 0]?.focus();
    }
  }, [open]);
  function select(action) {
    // El diálogo captura el disparador estable, no el ítem que se va a desmontar.
    close();
    onSelect(action, university);
  }
  return <div className="bo-menu-anchor">
    <Button variant="quiet" ref={trigger} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} disabled={pending}
      onClick={() => { focusLast.current = false; setOpen(value => !value); }}
      onKeyDown={event => {
        if (["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); focusLast.current = event.key === "ArrowUp"; setOpen(true); }
        if (event.key === "Escape" && open) { event.preventDefault(); close(); }
      }}>Más acciones <Icon name="chevron" className="bo-menu-trigger__chevron" /></Button>
    {open && <>
      <div className="bo-menu-scrim" aria-hidden="true" onClick={close} />
      <div ref={menu} id={id} className="bo-menu" role="menu" aria-label="Acciones de universidad"
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
        onKeyDown={event => {
          const controls = [...menu.current.querySelectorAll('[role="menuitem"]')];
          const index = controls.indexOf(document.activeElement);
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
          else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const next = event.key === "Home" ? 0 : event.key === "End" ? controls.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + controls.length) % controls.length;
            controls[next].focus();
          } else if (event.key === "Tab") { event.preventDefault(); close(); }
        }}>
        {items.map(item => <button key={item.action} role="menuitem" type="button" tabIndex={-1}
          className={`bo-menu__item${item.danger ? " bo-menu__item--danger bo-menu__destructive" : ""}`} onClick={() => select(item.action)}>
          <span className="bo-menu__icon"><Icon name={item.icon} /></span><span className="bo-menu__text"><span className="bo-menu__title">{item.label}</span><span className="bo-menu__hint">{item.hint}</span></span>
        </button>)}
      </div>
    </>}
  </div>;
}
