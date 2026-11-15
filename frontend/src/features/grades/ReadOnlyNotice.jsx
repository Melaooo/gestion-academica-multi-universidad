import { Notice } from "../../components/ui";

// Si se pueden cambiar las notas y evaluaciones de la sección: no con la sección desactivada ni
// con el acta cerrada (E7-05). La API responde 409 en esos casos.
export function isEditable(section) {
  return section.is_active && !section.record_closed;
}

// Aviso de por qué la sección es de solo lectura: solo el título.
export default function ReadOnlyNotice({ section }) {
  if (isEditable(section)) return null;
  return (
    <Notice tone="warning" title={section.is_active ? "El acta de la sección está cerrada." : "La sección está desactivada."} />
  );
}
