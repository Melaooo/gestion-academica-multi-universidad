import { afterAll, beforeAll } from "vitest";

// jsdom no implementa la modalidad nativa. Este apoyo reproduce open/close y
// sus eventos; foco, Escape y contenido inerte se verifican también en Chrome.
export function installDialogMock() {
  const original = {};
  beforeAll(() => {
    for (const name of ["showModal", "close"]) original[name] = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name);
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () {
      if (!this.open) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  });
  afterAll(() => {
    for (const name of ["showModal", "close"]) {
      if (original[name]) Object.defineProperty(HTMLDialogElement.prototype, name, original[name]);
      else delete HTMLDialogElement.prototype[name];
    }
  });
}
