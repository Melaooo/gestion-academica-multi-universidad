// Marcas de asistencia y formatos de la asistencia (E5).

// Las marcas que acepta la API, en el orden en que se muestran. En el porcentaje (E5-04 y E5-06)
// solo Presente cuenta como asistencia; Justificado cuenta como Ausente.
export const STATUSES = [
  { value: "present", label: "Presente", tone: "success" },
  { value: "absent", label: "Ausente", tone: "danger" },
  { value: "excused", label: "Justificado", tone: "warning" },
];

export const STATUS_BY_VALUE = Object.fromEntries(STATUSES.map((status) => [status.value, status]));

// Fecha de la API (AAAA-MM-DD) como DD-MM-AAAA, en UTC para que no se corra de día.
const DATE = new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

export function formatDate(value) {
  return DATE.format(new Date(value));
}

// Una fecha y hora de la API (por ejemplo, cuándo se corrigió una marca) como el día DD-MM-AAAA en
// Chile, la zona de las universidades, para que no se corra de día.
const CHILE_DAY = new Intl.DateTimeFormat("es-CL", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Santiago",
});

export function formatDayInChile(value) {
  return CHILE_DAY.format(new Date(value));
}

// Hoy en Chile como AAAA-MM-DD, el formato del campo de fecha. La API compara con la misma fecha.
const ISO_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" });

export function todayInChile() {
  return ISO_DAY.format(new Date());
}

// Las fechas que acepta la API para una clase: dentro del período y nunca después de hoy. `initial`
// es la fecha con que parte el formulario: hoy, si cae dentro del período.
export function dateBounds(period, today) {
  const max = today < period.end_date ? today : period.end_date;
  const initial = today >= period.start_date && today <= period.end_date ? today : "";
  return { min: period.start_date, max, initial };
}

// Cuántos alumnos quedaron en cada marca: «2 presentes · 1 ausente · 0 justificados».
export function countsLabel(counts) {
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return [
    plural(counts.present, "presente", "presentes"),
    plural(counts.absent, "ausente", "ausentes"),
    plural(counts.excused, "justificado", "justificados"),
  ].join(" · ");
}

// El porcentaje de asistencia de la API, que ya viene entero: «86 %».
export function formatPercent(value) {
  return `${value} %`;
}

export function personName(user) {
  return user.full_name || user.email;
}
