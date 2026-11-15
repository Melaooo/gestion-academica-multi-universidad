// Un guion donde falta un dato. Quien usa lector de pantalla oye `label`, que explica por qué falta.
export default function Dash({ label }) {
  return (
    <span className="sga-dash">
      — <span className="sga-sr-only">{label}</span>
    </span>
  );
}
