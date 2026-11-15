import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "../../components/ui";
import SyllabusText from "./SyllabusText";

// «Descargar PDF» de un syllabus redactado (E3-14). Usa la impresión del navegador, que en todos
// ofrece «Guardar como PDF»: así el PDF se ve igual que la pantalla y no hace falta otra librería.
// Mientras se imprime, agrega al final de <body> una hoja solo con el syllabus, y la clase
// sga-printing oculta todo lo demás al imprimir (syllabus.css); en pantalla no cambia nada. El
// título de la pestaña pasa a ser el nombre sugerido del archivo. Todo se deshace con el evento
// afterprint, que avisan todos los navegadores al cerrar el cuadro; si alguno no lo avisara, el
// botón vuelve a abrir la impresión con la hoja que ya está. `course` es { code, name } y
// `detail`, la línea bajo el título.
export default function DownloadPdfButton({ course, content, detail }) {
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!printing) return undefined;
    const { body } = document;
    const title = document.title;
    const finish = () => setPrinting(false);
    body.classList.add("sga-printing");
    document.title = `Syllabus ${course.code} ${course.name}`;
    window.addEventListener("afterprint", finish);
    // La hoja ya está en la página: este efecto corre después de dibujarla.
    window.print();
    return () => {
      window.removeEventListener("afterprint", finish);
      body.classList.remove("sga-printing");
      document.title = title;
    };
  }, [printing, course.code, course.name]);

  return (
    <>
      <Button variant="secondary" icon="download" onClick={() => (printing ? window.print() : setPrinting(true))}>
        Descargar PDF
      </Button>
      {printing &&
        createPortal(
          <article className="sga-syllabus-print">
            <header>
              <h1>
                Syllabus · {course.code} {course.name}
              </h1>
              {detail && <p>{detail}</p>}
            </header>
            <SyllabusText content={content} />
          </article>,
          document.body,
        )}
    </>
  );
}
