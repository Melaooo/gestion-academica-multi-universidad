// Formato de notas y promedios (E6-07, E6-12). La API los manda como texto decimal («5.0», «5.60»).

const GRADE = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const AVERAGE = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// «5.0» → «5,0».
export function formatGrade(value) {
  return GRADE.format(Number(value));
}

// El promedio siempre con dos decimales: «5.6» → «5,60».
export function formatAverage(value) {
  return AVERAGE.format(Number(value));
}

// Si la ponderación evaluada no llega al 100 %: el promedio es parcial y hay que decirlo.
export function isPartial(evaluatedWeight) {
  return Number(evaluatedWeight) < 100;
}
