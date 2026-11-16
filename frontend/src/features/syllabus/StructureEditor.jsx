import { useId, useLayoutEffect, useRef } from "react";

import { Button, DataTable, Icon } from "../../components/ui";
import { emptyEntry, emptyUnit, moveUnit, removeUnit } from "./structureForm";

// Errores de la API para un campo o una lista (cada uno es una lista de textos). `id` lo enlaza
// al campo (aria-describedby).
function Errors({ messages, id }) {
  return messages ? (
    <p className="sga-field__error" id={id} role="alert">
      {messages.join(" ")}
    </p>
  ) : null;
}

// Editor de unidades y cronograma (E3-04, E3-05 y E3-11). Es controlado: el estado vive en
// la página (`form`, ver structureForm.js) y cada cambio pasa por `onChange`.
// `errors` son los del último guardado, por key de fila (errorsByKey). `period` limita las fechas.
// Los campos van dentro de las tablas, como el cronograma del Figma (J2 · 02).
export default function StructureEditor({ form, onChange, errors, period, disabled }) {
  const uid = useId();
  const root = useRef(null);
  // Qué enfocar cuando la página aplique el cambio: al agregar, quitar o mover una fila, el foco
  // no se pierde. Es un selector dentro del editor.
  const focusNext = useRef(null);

  // En el mismo commit que pinta el cambio: con un efecto normal, el de un render anterior que
  // todavía no corrió podía leer el selector antes de que existiera la fila, y el foco se perdía.
  useLayoutEffect(() => {
    const selector = focusNext.current;
    if (!selector) return;
    focusNext.current = null;
    root.current?.querySelector(selector)?.focus();
  }, [form]);

  // Cambia el formulario y deja anotado qué enfocar después.
  function change(next, focusSelector) {
    focusNext.current = focusSelector;
    onChange(next);
  }

  // Cambia un campo de una fila de `list` ("units" o "schedule").
  function updateRow(list, key, field, value) {
    onChange({
      ...form,
      [list]: form[list].map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    });
  }

  // Agrega una fila y enfoca su primer campo.
  function addRow(list, row) {
    change({ ...form, [list]: [...form[list], row] }, `[data-row="${row.key}"][data-first]`);
  }

  // Tras quitar una fila, el foco va al «Quitar» de la fila que quedó en su lugar (o la anterior);
  // si la tabla quedó vacía, a su título.
  function afterRemove(list, index) {
    const neighbor = form[list][index + 1] ?? form[list][index - 1];
    return neighbor ? `[data-row="${neighbor.key}"][data-action="remove"]` : `[data-heading="${list}"]`;
  }

  function removeEntry(key) {
    const index = indexOf("schedule", key);
    change({ ...form, schedule: form.schedule.filter((entry) => entry.key !== key) }, afterRemove("schedule", index));
  }

  // Al mover una unidad, el foco sigue en el mismo botón; si quedó deshabilitado (llegó al
  // borde), pasa al de la dirección contraria.
  function move(unit, index, delta) {
    const target = index + delta;
    const reachedEdge = delta < 0 ? target === 0 : target === form.units.length - 1;
    const same = delta < 0 ? "up" : "down";
    const other = delta < 0 ? "down" : "up";
    const action = reachedEdge ? other : same;
    change(moveUnit(form, index, delta), `[data-row="${unit.key}"][data-action="${action}"]`);
  }

  const indexOf = (list, key) => form[list].findIndex((row) => row.key === key);

  // Errores de un campo de una fila: los mensajes, su id y los atributos que lo enlazan al campo.
  function fieldErrors(list, key, field) {
    const messages = errors[list][key]?.[field];
    const id = `${uid}-${key}-${field}-error`;
    const props = messages ? { "aria-invalid": true, "aria-describedby": id } : {};
    return { messages, id, props };
  }

  const unitColumns = [
    { key: "order", label: "N.º", align: "right", width: "56px", render: (unit) => indexOf("units", unit.key) + 1 },
    {
      key: "title",
      label: "Título",
      render: (unit) => {
        const n = indexOf("units", unit.key) + 1;
        const error = fieldErrors("units", unit.key, "title");
        return (
          <>
            <input
              className="sga-input"
              aria-label={`Título de la unidad ${n}`}
              data-row={unit.key}
              data-first=""
              value={unit.title}
              maxLength={200}
              onChange={(e) => updateRow("units", unit.key, "title", e.target.value)}
              {...error.props}
            />
            <Errors messages={error.messages} id={error.id} />
          </>
        );
      },
    },
    {
      key: "description",
      label: "Descripción (opcional)",
      render: (unit) => {
        const n = indexOf("units", unit.key) + 1;
        const error = fieldErrors("units", unit.key, "description");
        return (
          <>
            <textarea
              className="sga-input sga-textarea"
              aria-label={`Descripción de la unidad ${n}`}
              rows={2}
              value={unit.description}
              onChange={(e) => updateRow("units", unit.key, "description", e.target.value)}
              {...error.props}
            />
            <Errors messages={error.messages} id={error.id} />
          </>
        );
      },
    },
    {
      key: "actions",
      label: "",
      render: (unit) => {
        const index = indexOf("units", unit.key);
        return (
          <div className="sga-syllabus-row-actions">
            <Button
              variant="ghost"
              icon="chevron"
              className="sga-syllabus-up"
              aria-label={`Subir la unidad ${index + 1}`}
              data-row={unit.key}
              data-action="up"
              disabled={index === 0}
              onClick={() => move(unit, index, -1)}
            />
            <Button
              variant="ghost"
              icon="chevron"
              aria-label={`Bajar la unidad ${index + 1}`}
              data-row={unit.key}
              data-action="down"
              disabled={index === form.units.length - 1}
              onClick={() => move(unit, index, 1)}
            />
            <Button
              variant="ghost"
              icon="trash"
              aria-label={`Quitar la unidad ${index + 1}`}
              data-row={unit.key}
              data-action="remove"
              onClick={() => change(removeUnit(form, unit.key), afterRemove("units", index))}
            >
              Quitar
            </Button>
          </div>
        );
      },
    },
  ];

  const scheduleColumns = [
    {
      key: "date",
      label: "Fecha",
      width: "168px",
      render: (entry) => {
        const n = indexOf("schedule", entry.key) + 1;
        const error = fieldErrors("schedule", entry.key, "date");
        return (
          <>
            <input
              className="sga-input"
              type="date"
              aria-label={`Fecha de la actividad ${n}`}
              data-row={entry.key}
              data-first=""
              min={period.start_date}
              max={period.end_date}
              value={entry.date}
              onChange={(e) => updateRow("schedule", entry.key, "date", e.target.value)}
              {...error.props}
            />
            <Errors messages={error.messages} id={error.id} />
          </>
        );
      },
    },
    {
      key: "activity",
      label: "Actividad",
      render: (entry) => {
        const n = indexOf("schedule", entry.key) + 1;
        const error = fieldErrors("schedule", entry.key, "activity");
        return (
          <>
            <input
              className="sga-input"
              aria-label={`Actividad ${n}`}
              value={entry.activity}
              maxLength={200}
              onChange={(e) => updateRow("schedule", entry.key, "activity", e.target.value)}
              {...error.props}
            />
            <Errors messages={error.messages} id={error.id} />
          </>
        );
      },
    },
    {
      key: "unit",
      label: "Unidad",
      render: (entry) => {
        const n = indexOf("schedule", entry.key) + 1;
        const error = fieldErrors("schedule", entry.key, "unit");
        return (
          <>
            <div className="sga-select-wrap">
              <select
                className="sga-input sga-select"
                aria-label={`Unidad de la actividad ${n}`}
                value={entry.unitKey}
                onChange={(e) => updateRow("schedule", entry.key, "unitKey", e.target.value)}
                {...error.props}
              >
                <option value="">Sin unidad</option>
                {form.units.map((unit, unitIndex) => (
                  <option key={unit.key} value={unit.key}>
                    {unitIndex + 1}. {unit.title || "(sin título)"}
                  </option>
                ))}
              </select>
              <Icon name="chevron" size={16} className="sga-select__chevron" />
            </div>
            <Errors messages={error.messages} id={error.id} />
          </>
        );
      },
    },
    {
      key: "actions",
      label: "",
      render: (entry) => (
        <div className="sga-syllabus-row-actions">
          <Button
            variant="ghost"
            icon="trash"
            aria-label={`Quitar la actividad ${indexOf("schedule", entry.key) + 1}`}
            data-row={entry.key}
            data-action="remove"
            onClick={() => removeEntry(entry.key)}
          >
            Quitar
          </Button>
        </div>
      ),
    },
  ];

  return (
    <fieldset className="sga-syllabus-fieldset" disabled={disabled} ref={root}>
      <h3 className="sga-syllabus-subtitle" data-heading="units" tabIndex={-1}>
        Unidades
      </h3>
      <Errors messages={errors.unitsList} />
      <DataTable caption="Unidades" columns={unitColumns} rows={form.units} rowKey="key" empty="Todavía no hay unidades." />
      <div>
        <Button variant="secondary" icon="plus" onClick={() => addRow("units", emptyUnit())}>
          Agregar unidad
        </Button>
      </div>

      <h3 className="sga-syllabus-subtitle" data-heading="schedule" tabIndex={-1}>
        Actividades
      </h3>
      <Errors messages={errors.scheduleList} />
      <DataTable
        caption="Cronograma"
        columns={scheduleColumns}
        rows={form.schedule}
        rowKey="key"
        empty="Todavía no hay actividades en el cronograma."
      />
      <div>
        <Button variant="secondary" icon="plus" onClick={() => addRow("schedule", emptyEntry())}>
          Agregar actividad
        </Button>
      </div>
    </fieldset>
  );
}
