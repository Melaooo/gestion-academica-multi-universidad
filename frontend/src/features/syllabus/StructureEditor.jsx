import { FieldError } from "../academics/PeriodForm";
import { emptyEntry, emptyUnit, moveUnit, removeUnit } from "./structureForm";

// Editor de unidades y cronograma (E3-04, E3-05 y E3-11). Es controlado: el estado vive en
// la página (`form`, ver structureForm.js) y cada cambio pasa por `onChange`.
// `errors` son los del último guardado, por key de fila (errorsByKey). `period` limita las fechas.
export default function StructureEditor({ form, onChange, errors, period, disabled }) {
  // Cambia un campo de una fila de `list` ("units" o "schedule").
  function updateRow(list, key, field, value) {
    onChange({
      ...form,
      [list]: form[list].map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    });
  }

  function addRow(list, row) {
    onChange({ ...form, [list]: [...form[list], row] });
  }

  function removeEntry(key) {
    onChange({ ...form, schedule: form.schedule.filter((entry) => entry.key !== key) });
  }

  return (
    <fieldset className="syl-fieldset" disabled={disabled}>
      <h3 className="org-section-title">Unidades</h3>
      <FieldError messages={errors.unitsList} />
      {form.units.length === 0 ? (
        <p className="org-empty">Todavía no hay unidades.</p>
      ) : (
        <div className="syl-scroll">
          <table className="org-table syl-table">
            <thead>
              <tr>
                <th>N°</th>
                <th>Título</th>
                <th>Descripción (opcional)</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {form.units.map((unit, index) => {
                const unitErrors = errors.units[unit.key] ?? {};
                return (
                  <tr key={unit.key}>
                    <td>{index + 1}</td>
                    <td>
                      <input
                        className="org-input"
                        aria-label={`Título de la unidad ${index + 1}`}
                        value={unit.title}
                        maxLength={200}
                        onChange={(e) => updateRow("units", unit.key, "title", e.target.value)}
                      />
                      <FieldError messages={unitErrors.title} />
                    </td>
                    <td>
                      <textarea
                        className="org-input"
                        aria-label={`Descripción de la unidad ${index + 1}`}
                        rows={2}
                        value={unit.description}
                        onChange={(e) => updateRow("units", unit.key, "description", e.target.value)}
                      />
                      <FieldError messages={unitErrors.description} />
                    </td>
                    <td>
                      <div className="syl-row-actions">
                        <button
                          className="org-btn-small"
                          type="button"
                          aria-label={`Subir la unidad ${index + 1}`}
                          disabled={index === 0}
                          onClick={() => onChange(moveUnit(form, index, -1))}
                        >
                          ↑
                        </button>
                        <button
                          className="org-btn-small"
                          type="button"
                          aria-label={`Bajar la unidad ${index + 1}`}
                          disabled={index === form.units.length - 1}
                          onClick={() => onChange(moveUnit(form, index, 1))}
                        >
                          ↓
                        </button>
                        <button
                          className="org-btn-small-destructive"
                          type="button"
                          aria-label={`Quitar la unidad ${index + 1}`}
                          onClick={() => onChange(removeUnit(form, unit.key))}
                        >
                          Quitar
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="syl-add">
        <button className="org-btn-small" type="button" onClick={() => addRow("units", emptyUnit())}>
          + Agregar unidad
        </button>
      </div>

      <h3 className="org-section-title">Cronograma</h3>
      <FieldError messages={errors.scheduleList} />
      {form.schedule.length === 0 ? (
        <p className="org-empty">Todavía no hay actividades en el cronograma.</p>
      ) : (
        <div className="syl-scroll">
          <table className="org-table syl-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Actividad</th>
                <th>Unidad</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {form.schedule.map((entry, index) => {
                const entryErrors = errors.schedule[entry.key] ?? {};
                return (
                  <tr key={entry.key}>
                    <td>
                      <input
                        className="org-input"
                        type="date"
                        aria-label={`Fecha de la actividad ${index + 1}`}
                        min={period.start_date}
                        max={period.end_date}
                        value={entry.date}
                        onChange={(e) => updateRow("schedule", entry.key, "date", e.target.value)}
                      />
                      <FieldError messages={entryErrors.date} />
                    </td>
                    <td>
                      <input
                        className="org-input"
                        aria-label={`Actividad ${index + 1}`}
                        value={entry.activity}
                        maxLength={200}
                        onChange={(e) => updateRow("schedule", entry.key, "activity", e.target.value)}
                      />
                      <FieldError messages={entryErrors.activity} />
                    </td>
                    <td>
                      <select
                        className="org-input"
                        aria-label={`Unidad de la actividad ${index + 1}`}
                        value={entry.unitKey}
                        onChange={(e) => updateRow("schedule", entry.key, "unitKey", e.target.value)}
                      >
                        <option value="">Sin unidad</option>
                        {form.units.map((unit, unitIndex) => (
                          <option key={unit.key} value={unit.key}>
                            {unitIndex + 1}. {unit.title || "(sin título)"}
                          </option>
                        ))}
                      </select>
                      <FieldError messages={entryErrors.unit} />
                    </td>
                    <td>
                      <button
                        className="org-btn-small-destructive"
                        type="button"
                        aria-label={`Quitar la actividad ${index + 1}`}
                        onClick={() => removeEntry(entry.key)}
                      >
                        Quitar
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="syl-add">
        <button className="org-btn-small" type="button" onClick={() => addRow("schedule", emptyEntry())}>
          + Agregar actividad
        </button>
      </div>
    </fieldset>
  );
}
