export interface DecimalParseOptions {
  allowNegative?: boolean;
  min?: number;
  max?: number;
}

/**
 * Nettoie une saisie décimale libre en autorisant à la fois le point (.) et la virgule (,).
 * Préserve les états intermédiaires comme "12.", "12,", "0.", "-".
 */
export function sanitizeDecimalInput(
  raw: string,
  options: { allowNegative?: boolean } = {}
): string {
  const { allowNegative = false } = options;
  let out = "";
  let hasSep = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch >= "0" && ch <= "9") {
      out += ch;
    } else if ((ch === "." || ch === ",") && !hasSep) {
      hasSep = true;
      out += ch;
    } else if (ch === "-" && allowNegative && out.length === 0) {
      out += ch;
    }
  }

  return out;
}

/**
 * Parse une chaîne décimale acceptant "." ou "," comme séparateur.
 * Retourne null si la chaîne est vide ou incomplète (ex. "", "-", ".", ",").
 */
export function parseDecimalInput(
  raw: string | number | null | undefined,
  options: DecimalParseOptions = {}
): number | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    return clampDecimal(raw, options);
  }
  if (typeof raw !== "string") return null;

  const trimmed = raw.trim().replace(/\s+/g, "").replace(",", ".");
  if (!trimmed || trimmed === "-" || trimmed === "." || trimmed === "-.") {
    return null;
  }

  if (!/^-?\d*(\.\d*)?$/.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;

  if (!options.allowNegative && parsed < 0) {
    return clampDecimal(0, options);
  }

  return clampDecimal(parsed, options);
}

function clampDecimal(val: number, options: DecimalParseOptions): number {
  let out = val;
  if (options.min !== undefined && out < options.min) out = options.min;
  if (options.max !== undefined && out > options.max) out = options.max;
  return out;
}
