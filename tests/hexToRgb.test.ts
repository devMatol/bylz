import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hexToRgb, DEFAULT_ACCENT_COLOR, generateInvoicePdfBytes } from "../src/lib/generateInvoicePdf.ts";

const FALLBACK_RGB = {
  r: 0x7c / 255,
  g: 0x6f / 255,
  b: 0xe0 / 255,
};

function assertRgbClose(
  actual: { r: number; g: number; b: number },
  expected: { r: number; g: number; b: number }
) {
  assert.ok(!Number.isNaN(actual.r) && !Number.isNaN(actual.g) && !Number.isNaN(actual.b), "RGB channels must not be NaN");
  assert.ok(Math.abs(actual.r - expected.r) < 1e-6, `r mismatch: ${actual.r} vs ${expected.r}`);
  assert.ok(Math.abs(actual.g - expected.g) < 1e-6, `g mismatch: ${actual.g} vs ${expected.g}`);
  assert.ok(Math.abs(actual.b - expected.b) < 1e-6, `b mismatch: ${actual.b} vs ${expected.b}`);
}

describe("hexToRgb", () => {
  it("uses #7C6FE0 as default fallback", () => {
    assert.equal(DEFAULT_ACCENT_COLOR, "#7C6FE0");
  });

  it("falls back cleanly on var(--primary)", () => {
    assertRgbClose(hexToRgb("var(--primary)"), FALLBACK_RGB);
  });

  it("falls back cleanly on empty string", () => {
    assertRgbClose(hexToRgb(""), FALLBACK_RGB);
  });

  it("falls back cleanly on null and undefined", () => {
    assertRgbClose(hexToRgb(null), FALLBACK_RGB);
    assertRgbClose(hexToRgb(undefined), FALLBACK_RGB);
  });

  it("parses #RRGGBB (#2563EB)", () => {
    assertRgbClose(hexToRgb("#2563EB"), {
      r: 0x25 / 255,
      g: 0x63 / 255,
      b: 0xeb / 255,
    });
  });

  it("parses #RGB shorthand (#abc)", () => {
    assertRgbClose(hexToRgb("#abc"), {
      r: 0xaa / 255,
      g: 0xbb / 255,
      b: 0xcc / 255,
    });
  });

  it("falls back on hex without leading # (abc)", () => {
    assertRgbClose(hexToRgb("abc"), FALLBACK_RGB);
  });

  it("generates a valid PDF without throwing when accentColor is var(--primary)", async () => {
    const bytes = await generateInvoicePdfBytes({
      companyName: "MON AUTO",
      address: "1 rue du Garage, 75000 Paris",
      siret: "84957894300029",
      invoiceNumber: "DEV-2026-002",
      issueDate: "2026-12-15",
      dueDate: "2027-01-14",
      clientName: "Client Test",
      clientAddress: "2 rue Test, 75000 Paris",
      lines: [{ description: "Main d'oeuvre", quantity: 7, unitPrice: 60 }],
      vatRegime: "vat20",
      accentColor: "var(--primary)",
    });
    assert.ok(bytes instanceof Uint8Array && bytes.length > 500, "Generated PDF should be non-empty");
  });
});
