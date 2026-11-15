import { useId, useState } from "react";

import { EmptyState, TextArea } from "../../components/ui";
import { CONTENT_MAX_LENGTH } from "./markdown";
import SyllabusText from "./SyllabusText";

const COUNT_FORMAT = new Intl.NumberFormat("es-CL");

const TABS = [
  { value: "write", label: "Escribir" },
  { value: "preview", label: "Vista previa" },
];

// Editor del syllabus redactado (E3-14): el Markdown en «Escribir» y cómo se verá en «Vista
// previa», en pestañas, con el contador de caracteres. `error` es el mensaje de la API para
// `content`.
export default function SyllabusEditor({ value, onChange, error }) {
  const [tab, setTab] = useState("write");
  const id = useId();

  // Flechas izquierda y derecha entre pestañas, como pide el patrón de pestañas de WAI-ARIA.
  function handleKeyDown(event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = tab === "write" ? "preview" : "write";
    setTab(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  }

  return (
    <div className="sga-syllabus-editor">
      <div className="sga-syllabus-tabs" role="tablist" aria-label="Escribir o ver la vista previa">
        {TABS.map((item) => (
          <button
            key={item.value}
            id={`${id}-tab-${item.value}`}
            type="button"
            role="tab"
            className="sga-filter"
            aria-selected={tab === item.value}
            aria-controls={`${id}-panel`}
            tabIndex={tab === item.value ? 0 : -1}
            onClick={() => setTab(item.value)}
            onKeyDown={handleKeyDown}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${tab}`}>
        {tab === "write" ? (
          <TextArea
            label="Contenido del syllabus"
            rows={14}
            value={value}
            maxLength={CONTENT_MAX_LENGTH}
            onChange={(event) => onChange(event.target.value)}
            hint="En Markdown: ## para un título, - para una lista, **texto** para negrita y | para tablas."
            error={error}
          />
        ) : value.trim() ? (
          <SyllabusText content={value} className="sga-syllabus-text--preview" />
        ) : (
          <EmptyState>Todavía no hay texto para mostrar.</EmptyState>
        )}
      </div>
      <p className="sga-syllabus-counter sga-num">
        {COUNT_FORMAT.format(value.length)} de {COUNT_FORMAT.format(CONTENT_MAX_LENGTH)} caracteres
      </p>
    </div>
  );
}
