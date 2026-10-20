import { EmptyState, LoadingRows } from "./states";

// Tabla de datos del sistema. `columns`: [{ key, label, align: "left" | "right", width, header, render(row) }].
// `rows` es la lista; `rowKey` la propiedad que identifica cada fila (o una función).
// `loading` muestra barras grises del tamaño real; `empty` es el texto (o nodo) del estado vacío.
// `caption` queda solo para lectores de pantalla. En teléfono cada fila pasa a dos líneas
// con la etiqueta de la columna delante (data-label).
//
// Con `onRowClick`, la fila se puede activar con el mouse y con el teclado (Enter o espacio) y
// `selectedKey` marca la fila elegida con aria-selected. Es un atajo: la fila debe tener además
// una acción explícita (un botón «Ver» o «Revisar») para que el nombre accesible exista.
export default function DataTable({
  columns,
  rows,
  rowKey = "id",
  loading = false,
  empty = "No hay registros.",
  emptyAction,
  caption,
  onRowClick,
  selectedKey,
  className = "",
}) {
  const keyOf = typeof rowKey === "function" ? rowKey : (row) => row[rowKey];

  function handleKeyDown(event, row) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onRowClick(row);
    }
  }

  return (
    <div className={`sga-table-wrap ${className}`.trim()}>
      <table className="sga-table">
        {caption && <caption className="sga-sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={column.align === "right" ? "sga-table__num" : undefined}
                style={column.width ? { width: column.width } : undefined}
              >
                {column.label || <span className="sga-sr-only">{column.srLabel ?? "Acciones"}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={columns.length} className="sga-table__state">
                <LoadingRows rows={4} columns={columns.length} />
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="sga-table__state">
                <EmptyState action={emptyAction}>{empty}</EmptyState>
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const key = keyOf(row);
              const selected = selectedKey !== undefined && key === selectedKey;
              return (
                <tr
                  key={key}
                  className={onRowClick ? "sga-table__row--clickable" : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={onRowClick ? (event) => handleKeyDown(event, row) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  aria-selected={selectedKey !== undefined ? selected : undefined}
                >
                  {columns.map((column) => {
                    // Una columna con `header: true` es el encabezado de su fila (tablas campo/valor).
                    const Cell = column.header ? "th" : "td";
                    return (
                      <Cell
                        key={column.key}
                        scope={column.header ? "row" : undefined}
                        data-label={column.label}
                        className={column.align === "right" ? "sga-table__num" : undefined}
                      >
                        {column.render ? (
                          column.render(row)
                        ) : (
                          row[column.key] ?? (
                            <span className="sga-dash">
                              — <span className="sga-sr-only">sin dato</span>
                            </span>
                          )
                        )}
                      </Cell>
                    );
                  })}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
