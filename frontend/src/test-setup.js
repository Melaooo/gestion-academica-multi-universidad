import { configure } from "@testing-library/dom";

// Los findBy*/waitFor de testing-library vencen al segundo por defecto; con 40 archivos de pruebas
// en paralelo, una pantalla que encadena varias cargas puede tardar más sin estar mal.
configure({ asyncUtilTimeout: 4000 });
