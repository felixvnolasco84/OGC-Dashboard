import { describe, expect, it } from "vitest";
import { localReturnPath } from "./sign-in-return";

const origin = "https://ogc.example.test";

describe("returning from OGC sign-in", () => {
  it("retains applied filters and the fragment on an internal link", () => {
    const path = "/requisiciones/seguimiento?obra=obra&pendiente_operativo=entrega#resultados";
    expect(localReturnPath(path, origin)).toBe(path);
  });

  it.each(["https://external.example.test/report", "//external.example.test", "/\\external.example.test", "/sign-in/oauth", "/sign-up", "/accept-invitation"])(
    "rejects a destination that cannot be resumed from sign-in (%s)",
    value => expect(localReturnPath(value, origin)).toBeNull(),
  );
});
