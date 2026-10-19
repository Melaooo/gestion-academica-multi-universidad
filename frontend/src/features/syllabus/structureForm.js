// Conversión entre la propuesta de la API y el estado del editor.
//
// La API identifica la unidad de cada fila del cronograma por su número (`order`), que es
// su posición en la lista. En el editor las unidades se agregan, quitan y reordenan, así
// que cada fila lleva una `key` fija y el cronograma apunta a la key de su unidad
// (`unitKey`). Los números se calculan recién al guardar.

let lastKey = 0;
// Identificador local de una fila. También sirve como `key` de React.
export function newKey() {
  lastKey += 1;
  return `row-${lastKey}`;
}

export function emptyUnit() {
  return { key: newKey(), title: "", description: "" };
}

export function emptyEntry() {
  return { key: newKey(), date: "", activity: "", unitKey: "" };
}

// Propuesta de la API → estado del editor.
export function toForm(structure) {
  const units = structure.units.map((unit) => ({
    key: newKey(),
    title: unit.title,
    description: unit.description,
  }));
  // `order` empieza en 1; la unidad n está en la posición n - 1.
  const schedule = structure.schedule.map((entry) => ({
    key: newKey(),
    date: entry.date,
    activity: entry.activity,
    unitKey: entry.unit === null ? "" : (units[entry.unit - 1]?.key ?? ""),
  }));
  return { units, schedule };
}

// Estado del editor → body del PUT. Una fila cuya unidad se quitó queda sin unidad.
export function toContent(form) {
  const orderByKey = new Map(form.units.map((unit, index) => [unit.key, index + 1]));
  return {
    units: form.units.map(({ title, description }) => ({ title, description })),
    schedule: form.schedule.map(({ date, activity, unitKey }) => ({
      date,
      activity,
      unit: orderByKey.get(unitKey) ?? null,
    })),
  };
}

// Errores de un 400 → errores por fila. La API indica la posición de cada fila con error
// ({"schedule": {"1": {"date": [...]}}}); se pasan a la key de la fila, para que sigan
// junto a la fila correcta aunque el profesor agregue o quite otras antes de volver a guardar.
// Un error de la lista completa (un arreglo de mensajes) queda en `unitsList` o `scheduleList`.
export function errorsByKey(data, form) {
  const errors = { units: {}, schedule: {} };
  for (const list of ["units", "schedule"]) {
    const value = data[list];
    if (Array.isArray(value) && typeof value[0] === "string") {
      errors[`${list}List`] = value;
    } else if (value) {
      for (const [position, fieldErrors] of Object.entries(value)) {
        const row = form[list][Number(position)];
        if (row && fieldErrors) errors[list][row.key] = fieldErrors;
      }
    }
  }
  if (data.detail) errors.detail = data.detail;
  return errors;
}

// Mueve la unidad de `index` una posición hacia arriba (-1) o hacia abajo (+1).
export function moveUnit(form, index, delta) {
  const target = index + delta;
  if (target < 0 || target >= form.units.length) return form;
  const units = [...form.units];
  [units[index], units[target]] = [units[target], units[index]];
  return { ...form, units };
}

// Quita una unidad; las filas del cronograma que apuntaban a ella quedan sin unidad.
export function removeUnit(form, key) {
  return {
    units: form.units.filter((unit) => unit.key !== key),
    schedule: form.schedule.map((entry) => (entry.unitKey === key ? { ...entry, unitKey: "" } : entry)),
  };
}
