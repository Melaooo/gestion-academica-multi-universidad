// Formatos y cálculos de las evaluaciones y sus ponderaciones (E6-01 a E6-05).

const PERCENT = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });

// Fecha de la API (AAAA-MM-DD) como DD-MM-AAAA, en UTC para que no se corra de día.
const DATE = new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

export function formatDate(value) {
  return DATE.format(new Date(value));
}

// «30 %», «33,33 %». Acepta el string decimal de la API («30.00») o un número.
export function formatPercent(value) {
  return `${PERCENT.format(Number(value))} %`;
}

// La ponderación de la API como valor del campo: «30.00» → «30», null → vacío.
export function weightInput(weight) {
  return weight === null ? "" : String(Number(weight));
}

// El valor de un campo de ponderación en centésimas, para sumar sin errores de coma flotante:
// vacío → null (no entra al promedio); NaN si no es un número mayor que 0 y hasta 100 con
// hasta 2 decimales, como lo exige la API.
export function parseWeight(text) {
  const value = text.trim();
  if (!value) return null;
  if (!/^\d+([.,]\d{1,2})?$/.test(value)) return NaN;
  const hundredths = Math.round(Number(value.replace(",", ".")) * 100);
  return hundredths > 0 && hundredths <= 10000 ? hundredths : NaN;
}

// Lo que suman los campos del editor: el total en centésimas, cuántas evaluaciones tienen
// ponderación y cuáles tienen un valor inválido.
export function summarizeWeights(evaluations, draft) {
  let total = 0;
  let weighted = 0;
  const invalid = [];
  for (const evaluation of evaluations) {
    const hundredths = parseWeight(draft[evaluation.id] ?? "");
    if (Number.isNaN(hundredths)) invalid.push(evaluation);
    else if (hundredths !== null) {
      total += hundredths;
      weighted += 1;
    }
  }
  return { total, weighted, invalid, ready: invalid.length === 0 && weighted > 0 && total === 10000 };
}

// Todos los mensajes de un error de la API, venga como texto, lista u objeto anidado
// (por ejemplo, `weights: [{}, { weight: ["..."] }]` cuando falla un ítem).
export function apiMessages(value) {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(apiMessages);
  if (value && typeof value === "object") return Object.values(value).flatMap(apiMessages);
  return [];
}
