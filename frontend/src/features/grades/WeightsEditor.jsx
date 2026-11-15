import { useId, useState } from "react";

import { apiFetch } from "../../api/client";
import { Button, Card, DataTable, FormError, Notice, PageActions } from "../../components/ui";
import { apiMessages, formatPercent, parseWeight, summarizeWeights, weightInput } from "./format";

// El estado del editor en una frase: qué falta para poder guardar.
function draftStatus({ total, weighted, invalid, ready }) {
  if (invalid.length > 0) {
    const names = invalid.map((evaluation) => `«${evaluation.name}»`).join(", ");
    return `Revisa ${names}: cada ponderación debe ser mayor que 0 y hasta 100, con hasta 2 decimales.`;
  }
  if (weighted === 0) return "Al menos una evaluación debe tener ponderación.";
  const sum = `Total: ${formatPercent(total / 100)}`;
  if (ready) return `${sum} · listas para guardar.`;
  const gap = formatPercent(Math.abs(10000 - total) / 100);
  return `${sum}: deben sumar 100 % (${total < 10000 ? "faltan" : "sobran"} ${gap}).`;
}

// Ponderaciones de todas las evaluaciones de la sección a la vez (E6-05): un porcentaje por
// evaluación, o vacío si no entra al promedio. El total se recalcula al escribir y solo se
// puede guardar cuando suma exactamente 100 %; si la API igual lo rechaza, no guarda nada y
// se muestra su mensaje. `onSaved(structure)` recibe la estructura que devuelve la API.
export default function WeightsEditor({ url, evaluations, onSaved }) {
  const [draft, setDraft] = useState(() =>
    Object.fromEntries(evaluations.map((evaluation) => [evaluation.id, weightInput(evaluation.weight)])),
  );
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const statusId = useId();
  const summary = summarizeWeights(evaluations, draft);
  const invalidIds = new Set(summary.invalid.map((evaluation) => evaluation.id));

  async function handleSubmit(event) {
    event.preventDefault();
    if (!summary.ready) return;
    setSending(true);
    setError(null);
    try {
      const weights = evaluations.map((evaluation) => {
        const hundredths = parseWeight(draft[evaluation.id] ?? "");
        return { evaluation: evaluation.id, weight: hundredths === null ? null : hundredths / 100 };
      });
      const structure = await apiFetch(url, { method: "PUT", body: { weights } });
      setSending(false);
      onSaved(structure);
    } catch (err) {
      const messages = apiMessages(err.data?.weights ?? err.data?.detail);
      setError(messages.length > 0 ? messages.join(" ") : "No se pudieron guardar las ponderaciones.");
      setSending(false);
    }
  }

  const columns = [
    { key: "name", label: "Evaluación", header: true, render: (evaluation) => evaluation.name },
    {
      key: "weight",
      label: "Ponderación",
      align: "right",
      render: (evaluation) => (
        <span className="sga-grades-weight">
          <input
            className="sga-input sga-num"
            type="number"
            inputMode="decimal"
            min="0.01"
            max="100"
            step="0.01"
            aria-label={`Ponderación de ${evaluation.name} (%)`}
            aria-invalid={invalidIds.has(evaluation.id) || undefined}
            aria-describedby={statusId}
            value={draft[evaluation.id] ?? ""}
            onChange={(event) => {
              setError(null);
              setDraft((current) => ({ ...current, [evaluation.id]: event.target.value }));
            }}
          />
          <span className="sga-grades-weight__unit" aria-hidden="true">
            %
          </span>
        </span>
      ),
    },
  ];

  return (
    <form onSubmit={handleSubmit}>
      <Card
        flush
        title="Ponderaciones"
        meta="Cuánto pesa cada evaluación en el promedio. Deja en blanco las que no entran al promedio."
      >
        <DataTable columns={columns} rows={evaluations} caption="Ponderaciones" />
        <div className="sga-grades-weights__footer">
          {/* Siempre montado: los lectores de pantalla anuncian el total a medida que cambia. */}
          <Notice tone={summary.ready ? "success" : "warning"} id={statusId}>
            {draftStatus(summary)}
          </Notice>
          {error && <FormError>{error}</FormError>}
          <PageActions>
            <Button type="submit" pending={sending} disabled={!summary.ready}>
              Guardar ponderaciones
            </Button>
          </PageActions>
        </div>
      </Card>
    </form>
  );
}
