// «Control 1 de Ana Pérez»: los botones se repiten en cada fila, así su nombre dice de cuál son.
export function gradeLabel(grade) {
  return `${grade.evaluation.name} de ${grade.student.full_name}`;
}

// Estados de una solicitud, como los manda la API (campo `status`), con la etiqueta que se muestra
// y el tono de su chip (StatusChip). Aplicada es la que se aplicó sola al reabrirse el acta, sin que
// nadie la resolviera.
export const REQUEST_STATUS = {
  pending: { label: "Pendiente", tone: "warning" },
  approved: { label: "Aprobada", tone: "success" },
  rejected: { label: "Rechazada", tone: "danger" },
  applied: { label: "Aplicada", tone: "info" },
};

// Una fecha y hora de la API (cuándo se pidió o se resolvió una solicitud) como el día DD-MM-AAAA
// en Chile, la zona de las universidades, para que no se corra de día.
const CHILE_DAY = new Intl.DateTimeFormat("es-CL", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Santiago",
});

export function formatDay(value) {
  return CHILE_DAY.format(new Date(value));
}
