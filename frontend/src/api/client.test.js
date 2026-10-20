import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "./client";

function respond(status, data) {
  return vi.fn(async () => ({ ok: status < 400, status, json: async () => data }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

describe("apiFetch", () => {
  it("manda un objeto como JSON, con el token CSRF", async () => {
    document.cookie = "csrftoken=abc";
    const fetch = respond(200, { ok: true });
    vi.stubGlobal("fetch", fetch);

    await apiFetch("/api/x/", { method: "POST", body: { a: 1 } });

    const [, options] = fetch.mock.calls[0];
    expect(options.headers).toEqual({ "Content-Type": "application/json", "X-CSRFToken": "abc" });
    expect(options.body).toBe('{"a":1}');
    expect(options.credentials).toBe("include");
  });

  it("manda un FormData tal cual, sin fijar el Content-Type", async () => {
    const fetch = respond(200, {});
    vi.stubGlobal("fetch", fetch);
    const form = new FormData();
    form.append("file", new File(["%PDF-1.4"], "a.pdf", { type: "application/pdf" }));

    await apiFetch("/api/x/", { method: "PUT", body: form });

    const [, options] = fetch.mock.calls[0];
    expect(options.body).toBe(form);
    expect(options.headers["Content-Type"]).toBeUndefined();
    expect(options.headers).toHaveProperty("X-CSRFToken");
  });

  it("lanza un error con el código y el cuerpo de la respuesta", async () => {
    vi.stubGlobal("fetch", respond(409, { detail: "Conflicto." }));

    await expect(apiFetch("/api/x/", { method: "POST" })).rejects.toMatchObject({
      status: 409,
      data: { detail: "Conflicto." },
    });
  });
});
