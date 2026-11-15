import { StatusChip } from "../../components/ui";
import { STATUS_BY_VALUE } from "./format";

// La marca de un alumno en una clase como chip, con su nombre escrito y no solo el color, o «Sin
// registro» si no tiene, porque se inscribió después de la clase. La ven el profesor (E5-02) y el
// alumno (E5-05).
export default function MarkChip({ status }) {
  if (status === null) return <StatusChip tone="neutral">Sin registro</StatusChip>;
  const { tone, label } = STATUS_BY_VALUE[status];
  return <StatusChip tone={tone}>{label}</StatusChip>;
}
