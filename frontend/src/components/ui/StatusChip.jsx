// Chip de estado: tinte pálido con tinta oscura del mismo tono, uno por fila.
// `tone`: success, warning, danger, info (nuevo) o neutral.
export default function StatusChip({ tone = "neutral", children, className = "", ...props }) {
  return (
    <span className={`sga-chip sga-chip--${tone} ${className}`.trim()} {...props}>
      {children}
    </span>
  );
}
