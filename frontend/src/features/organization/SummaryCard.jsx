import { Card } from "../../components/ui";

import "./organization.css";

// Tabla «Resumen» campo/valor de una ficha (Figma J1-05). `title` es el nombre del objeto,
// así la ficha tiene un encabezado visible dentro del lienzo; `rows` es [{ field, value }].
// Cada campo es el encabezado de su fila (<th scope="row">), así el lector de pantalla
// anuncia «Facultad: Facultad de Ingeniería» en vez de dos celdas sueltas.
export default function SummaryCard({ title, meta = "Resumen", actions, rows }) {
  return (
    <Card title={title} meta={meta} actions={actions} flush>
      <div className="sga-table-wrap">
        <table className="sga-table sga-organization-summary">
          <caption className="sga-sr-only">{`Resumen de ${title}`}</caption>
          <thead>
            <tr>
              <th scope="col" style={{ width: "35%" }}>
                Campo
              </th>
              <th scope="col">Valor</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.field}>
                <th scope="row" className="sga-organization-summary__field">
                  {row.field}
                </th>
                <td>{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
