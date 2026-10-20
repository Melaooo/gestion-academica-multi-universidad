import { useEffect, useRef } from "react";

import { Button, Card, DataTable, Notice, PageActions } from "../../../components/ui";

const COLUMNS = [
  { key: "field", label: "Campo", width: "40%", header: true },
  { key: "value", label: "Valor" },
];

// Resultado de registrar o editar una universidad: aviso de éxito, resumen y los caminos a seguir.
// El título del aviso recibe el foco para que el lector de pantalla anuncie el resultado.
export default function UniversitySaved({ university, editing = false }) {
  const heading = useRef(null);
  useEffect(() => {
    heading.current.focus();
  }, []);
  return (
    <>
      <Notice tone="success">
        <h2 ref={heading} tabIndex={-1} className="sga-platform-focus-title">
          {editing ? "Cambios guardados" : "Universidad registrada"}
        </h2>
        <p>{editing ? "Los datos de la universidad se actualizaron correctamente." : "La universidad se registró correctamente."}</p>
      </Notice>
      <Card title="Resumen" flush>
        <DataTable
          columns={COLUMNS}
          rows={[
            { id: "name", field: "Universidad", value: university.name },
            { id: "domain", field: "Dominio institucional", value: university.domain },
          ]}
          caption={`Datos de ${university.name}`}
        />
      </Card>
      <PageActions>
        <Button size="lg" to="/superadmin/universidades">
          Volver al listado
        </Button>
        <Button variant="secondary" size="lg" to={`/superadmin/universidades/${university.id}`}>
          Ver universidad
        </Button>
      </PageActions>
    </>
  );
}
