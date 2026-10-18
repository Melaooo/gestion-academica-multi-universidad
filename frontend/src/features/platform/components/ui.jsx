import { useId, useState } from "react";

export function Icon({ name, ...props }) {
  const paths = {
    eye: <><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
    "eye-off": <><path d="m3 3 18 18M10 5a12 12 0 0 1 12 7 18 18 0 0 1-4 5M6 6a20 20 0 0 0-4 6s3 7 10 7a12 12 0 0 0 4-1" /><path d="M10 10a3 3 0 0 0 4 4" /></>,
    chevron: <path d="m6 9 6 6 6-6" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1" /></>,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6m0-10v1" /></>,
    warning: <><path d="m12 3 10 18H2Z" /><path d="M12 9v5m0 3v1" /></>,
    trash: <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" /></>,
    home: <><path d="m3 10 9-7 9 7v10H3Z" /><path d="M9 20v-7h6v7" /></>,
    university: <><path d="m3 8 9-5 9 5ZM3 21h18M5 11v7m7-7v7m7-7v7" /></>,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    logout: <path d="M9 4H4v16h5m5-13 5 5-5 5M8 12h11" />,
    menu: <path d="M4 6h16M4 12h16M4 18h16" />,
    plus: <path d="M12 5v14M5 12h14" />,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" /></>,
    check: <path d="m5 12 4 4L19 6" />,
  };
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]}</svg>;
}

export function Brand({ ocean = false }) {
  if (ocean) return <span className="bo-brand"><span className="bo-mark" aria-hidden="true"><span className="bo-mark__b">b</span><span className="bo-mark__dot" /></span><span className="bo-brand-copy"><span className="bo-brand__name">Berliné</span><span className="bo-brand__tag">Gestión académica</span></span></span>;
  return <span className="sa-brand"><span className="sa-brand-mark" aria-hidden="true">b.</span><span>Berliné<span className="sa-brand-caption">Gestión académica</span></span></span>;
}

export function Spinner({ accent = false }) {
  return <span className={`bo-spinner${accent ? " bo-spinner--accent" : ""}`} aria-hidden="true" />;
}

export function Button({ children, pending = false, variant = "primary", className = "", disabled, rowAction = false, ...props }) {
  const tone = { quiet: "soft", "text-danger": "quiet", subtle: "quiet" }[variant] ?? variant;
  const oceanClass = rowAction ? `bo-chip${variant === "text-danger" ? " bo-chip--danger" : ""}` : `bo-btn bo-btn--${tone}`;
  return <button type="button" {...props} className={`sa-button sa-button--${variant} ${oceanClass} ${className}`} disabled={disabled || pending} aria-busy={pending || undefined}>
    {pending && <Spinner accent={tone === "soft" || tone === "quiet"} />}{children}
  </button>;
}

export function IconButton({ label, icon, className = "", ...props }) {
  return <Button {...props} variant="quiet" aria-label={label} title={label} className={`bo-iconbtn ${className}`}><Icon name={icon} /></Button>;
}

export function Field({ label, hint, error, id: providedId, revealPassword = false, ...props }) {
  const [visible, setVisible] = useState(false);
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const description = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="sa-field bo-field">
      <label className="bo-label" htmlFor={id}>{label}</label>
      <div className="bo-input"><input {...props} type={revealPassword ? (visible ? "text" : "password") : props.type} id={id} aria-invalid={error ? true : undefined} aria-describedby={description} />
        {revealPassword && <button type="button" className="bo-input__reveal" aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
          aria-pressed={visible} aria-controls={id} disabled={props.disabled || props.readOnly} onClick={() => setVisible(value => !value)}><Icon name={visible ? "eye-off" : "eye"} /></button>}
      </div>
      {hint && <p className="sa-field-hint bo-help" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="sa-field-error bo-help bo-help--error" id={`${id}-error`}>{error}</p>}
    </div>
  );
}

export function Alert({ children, title }) {
  return <div className="sa-alert bo-alert bo-alert--danger" role="alert"><Icon name="info" className="bo-alert__icon" /><div>{title && <strong className="bo-alert__title">{title}</strong>}<div>{children}</div></div></div>;
}

export function LoadingState({ children, skeleton = false }) {
  return <div className="sa-loading bo-loading" role="status"><span>{children}</span>{skeleton && <div className="bo-loading__skeleton" aria-hidden="true">{[0, 1, 2].map(row => <div className="bo-skeleton-row" key={row}>{[0, 1, 2].map(cell => <span className="bo-skeleton" key={cell} />)}</div>)}</div>}</div>;
}

export function PageHeader({ eyebrow, title, children }) {
  return <header className="sa-page-heading bo-page-header"><div>{eyebrow && <p className="sa-eyebrow bo-sr-only">{eyebrow}</p>}<h1 className="bo-page-title">{title}</h1>{children && <p className="sa-description bo-page-desc">{children}</p>}</div></header>;
}

export function StatusBadge({ active }) {
  return <span className={`sa-status-badge ${active ? "is-active bo-badge--active" : "is-inactive bo-badge--inactive"} bo-badge`}>{active ? "Activa" : "Desactivada"}</span>;
}

export function SearchField({ id, label, ...props }) {
  return <div className="bo-search"><label className="bo-sr-only" htmlFor={id}>{label}</label><div className="bo-input"><Icon name="search" /><input {...props} type="search" id={id} /></div></div>;
}

export function SegmentedFilter({ options, value, onChange, labelledBy }) {
  const index = Math.max(0, options.findIndex(option => option.value === value));
  return <div className="bo-seg" role="group" aria-labelledby={labelledBy} style={{ "--bo-seg-count": options.length, "--bo-seg-index": index }}>
    <span className="bo-seg__thumb" aria-hidden="true" />
    {options.map(option => <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>;
}

export function EmptyState({ title, children }) {
  return <div className="bo-empty"><h3 className="bo-empty__title">{title}</h3>{children}</div>;
}

export function PasswordField(props) { return <Field {...props} revealPassword />; }
