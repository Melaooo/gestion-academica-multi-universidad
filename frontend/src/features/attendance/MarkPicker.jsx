import { Icon } from "../../components/ui";
import { STATUSES } from "./format";

// Las tres marcas de un alumno, como botones de opción: con las flechas se cambia de marca y con
// Tab se pasa al alumno siguiente. La marca elegida lleva además un ícono, no solo color. Sin
// `value`, ninguna queda elegida. Lo usan registrar una clase (E5-01) y corregirla (E5-03).
export default function MarkPicker({ enrollment, name, value, onChange, disabled }) {
  return (
    <fieldset className="sga-attendance-marks">
      <legend className="sga-sr-only">Marca de {name}</legend>
      {STATUSES.map((status) => (
        <label key={status.value} className={`sga-attendance-mark sga-attendance-mark--${status.value}`}>
          <input
            type="radio"
            className="sga-sr-only"
            name={`mark-${enrollment}`}
            value={status.value}
            checked={value === status.value}
            disabled={disabled}
            onChange={() => onChange(status.value)}
          />
          {value === status.value && <Icon name="check" size={14} />}
          <span>{status.label}</span>
        </label>
      ))}
    </fieldset>
  );
}
