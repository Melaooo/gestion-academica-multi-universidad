import { Card, DataTable, EmptyState, StatusChip } from "../../components/ui";
import { formatGrade } from "../grades/gradeEntry";
import { formatDay, REQUEST_STATUS } from "./format";

// Las solicitudes de excepción de la sección (E7-07), de la más reciente a la más antigua, para que
// el profesor sepa si ya se resolvieron: de qué nota son, qué cambio se pidió y por qué, cuándo y
// quién la pidió, y su estado. Una rechazada muestra el motivo, y una resuelta, cuándo y quién la
// resolvió. Una aplicada no la resolvió nadie: se aplicó sola al reabrirse el acta, y dice cuándo.
export default function ExceptionRequestsCard({ requests }) {
  const count = requests.length;
  const pending = requests.filter((request) => request.status === "pending").length;
  const meta = [`${count} ${count === 1 ? "solicitud" : "solicitudes"}`];
  if (pending > 0) meta.push(`${pending} ${pending === 1 ? "pendiente" : "pendientes"}`);

  const columns = [
    { key: "evaluation", label: "Evaluación", render: (request) => request.grade.evaluation.name },
    {
      key: "student",
      label: "Alumno",
      header: true,
      render: ({ grade: { student } }) => (
        <span className="sga-exceptions-stack">
          <span className="sga-table__cell-main">{student.full_name}</span>
          <span className="sga-table__sub">{student.email}</span>
        </span>
      ),
    },
    {
      key: "change",
      label: "Cambio",
      render: (request) => (
        <span className="sga-num">
          {formatGrade(request.previous_value)}
          <span aria-hidden="true"> → </span>
          <span className="sga-sr-only"> a </span>
          {formatGrade(request.proposed_value)}
        </span>
      ),
    },
    {
      key: "justification",
      label: "Justificación",
      render: (request) => <span className="sga-exceptions-text">{request.justification}</span>,
    },
    {
      key: "requested",
      label: "Pedida",
      render: (request) => (
        <span className="sga-exceptions-stack">
          <span className="sga-num">{formatDay(request.requested_at)}</span>
          <span className="sga-table__sub">{request.requested_by.full_name}</span>
        </span>
      ),
    },
    {
      key: "status",
      label: "Estado",
      render: (request) => {
        const status = REQUEST_STATUS[request.status];
        return (
          <span className="sga-exceptions-stack">
            <StatusChip tone={status.tone}>{status.label}</StatusChip>
            {request.status === "rejected" && (
              <span className="sga-exceptions-text">Motivo: {request.rejection_reason}</span>
            )}
            {request.reviewed_at &&
              (request.reviewed_by ? (
                <span className="sga-table__sub">
                  {/* El Admin de Facultad no tiene perfil, así que puede venir sin nombre. */}
                  Resuelta el {formatDay(request.reviewed_at)} por {request.reviewed_by.full_name || request.reviewed_by.email}
                </span>
              ) : (
                <span className="sga-table__sub">
                  Aplicada el {formatDay(request.reviewed_at)}, al reabrirse el acta
                </span>
              ))}
          </span>
        );
      },
    },
  ];

  return (
    <Card title="Solicitudes de excepción" meta={meta.join(" · ")} flush={count > 0}>
      {count === 0 ? (
        <EmptyState>Todavía no se han pedido excepciones en esta sección.</EmptyState>
      ) : (
        <DataTable columns={columns} rows={requests} caption="Solicitudes de excepción de la sección" />
      )}
    </Card>
  );
}
