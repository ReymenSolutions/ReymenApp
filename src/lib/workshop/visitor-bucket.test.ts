import { describe, expect, it } from "vitest";
import { visitorBucket } from "./visitor-bucket";

describe("cubeta del visitante para el límite del formulario", () => {
  it("IPv4 por dirección y IPv4 mapeada", () => {
    expect(visitorBucket("192.0.2.7")).toBe("192.0.2.7");
    expect(visitorBucket("::ffff:192.0.2.7")).toBe("192.0.2.7");
  });
  it("IPv6 agrupada por /64, aunque cambie la parte del equipo", () => {
    expect(visitorBucket("2001:db8:aa:bb:1:2:3:4")).toBe("2001:db8:aa:bb::/64");
    expect(visitorBucket("2001:db8:aa:bb::9")).toBe("2001:db8:aa:bb::/64");
    expect(visitorBucket("2001:0db8:00aa:00bb:ffff::1")).toBe("2001:db8:aa:bb::/64");
    expect(visitorBucket("2001:db8::1")).toBe("2001:db8:0:0::/64");
  });
  it("sin IP válida cae en unknown", () => {
    expect(visitorBucket(null)).toBe("unknown");
    expect(visitorBucket("no-es-ip")).toBe("unknown");
  });
});
