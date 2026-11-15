// Cómo se ve un indicador {value, reason} de los reportes de notas (acuerdo común de indicadores,
// puntos 19, 20 y 24): con valor, `reason` es null; sin valor, `value` es null y `reason` dice por qué.

// Por qué falta un indicador, en palabras. Un código que no conocemos no rompe la pantalla.
const REASON_TEXT = {
    no_grades: "Sin notas oficiales registradas.",
    invalid_weights: "Las ponderaciones no suman 100 %.",
    no_attendance: "Sin asistencias registradas.",
};

export function reasonText(reason) {
    return REASON_TEXT[reason] ?? "Sin datos para mostrar.";
}

// El valor de un indicador con el formato dado (formatGrade, formatPercent…) o «—» si falta.
// Un cero es un valor: solo falta cuando es null.
export function formatIndicator(indicator, format) {
    return indicator.value === null ? "—" : format(indicator.value);
}
