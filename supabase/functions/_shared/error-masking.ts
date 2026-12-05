const SENSITIVE_KEY_PATTERN =
  /^(?:.*_)?(?:password|passwd|pwd|secret|token|access_token|refresh_token|api_key|apikey|authorization|auth_header|cookie|set-cookie|cron_secret|x-cron-secret|client_secret|service_role|service_role_key|private_key|iban|bic_iban|email|phone|telephone|tel|form_values|input_values)$/i;

const SECRET_TEXT_ONLY_KEY_PATTERN =
  /^(?:.*_)?(?:password|passwd|pwd|secret|token|access_token|refresh_token|api_key|apikey|authorization|auth_header|cookie|set-cookie|cron_secret|x-cron-secret|client_secret|service_role|service_role_key|private_key|iban|bic_iban)$/i;

/**
 * Masque jetons, mots de passe, en-têtes Authorization, clés API et IBAN dans une chaîne.
 */
export function maskSensitiveText(input: string | null | undefined): string {
  if (input == null) return "";
  let out = String(input);

  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [MASKED]");
  out = out.replace(/Basic\s+[A-Za-z0-9+/=]+/gi, "Basic [MASKED]");
  out = out.replace(
    /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
    "[JWT_MASKED]",
  );

  out = out.replace(/\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g, "[KEY_MASKED]");
  out = out.replace(/\bwhsec_[A-Za-z0-9]{10,}\b/g, "[KEY_MASKED]");
  out = out.replace(/\bre_[A-Za-z0-9_]{10,}\b/g, "[KEY_MASKED]");
  out = out.replace(/\bAIza[A-Za-z0-9_-]{20,}\b/g, "[KEY_MASKED]");
  out = out.replace(/\bsb_secret_[A-Za-z0-9_-]{10,}\b/g, "[KEY_MASKED]");
  out = out.replace(/\bsbp_[A-Za-z0-9]{10,}\b/g, "[KEY_MASKED]");

  out = out.replace(
    /("?(?:password|passwd|pwd|secret|token|access_token|refresh_token|api_key|apikey|authorization|x-cron-secret|cron_secret|client_secret|service_role_key|private_key)"?\s*[:=]\s*)"[^"]*"/gi,
    '$1"[MASKED]"',
  );
  out = out.replace(
    /\b(password|passwd|pwd|secret|token|access_token|refresh_token|api_key|apikey|x-cron-secret|cron_secret|client_secret|service_role_key)=([^\s&;,]+)/gi,
    "$1=[MASKED]",
  );

  // IBAN européens (avec ou sans espaces)
  out = out.replace(
    /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g,
    "[IBAN_MASKED]",
  );

  return out;
}

/**
 * Masque les e-mails et numéros de téléphone pour les rapports côté navigateur (zéro PII).
 */
export function stripPiiFromText(input: string | null | undefined): string {
  const masked = maskSensitiveText(input);
  return masked
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[EMAIL_MASKED]")
    .replace(/(?:\+\d{1,3}[\s.-]?)?(?:\(0\)|0)\s?[1-9](?:[\s.-]?\d{2}){4}\b/g, "[PHONE_MASKED]");
}

/**
 * Masque récursivement secrets et IBAN dans un objet JSON (serveur).
 */
export function maskSensitiveJson(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return maskSensitiveText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => maskSensitiveJson(item, depth + 1));
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_TEXT_ONLY_KEY_PATTERN.test(key)) {
        out[key] = "[MASKED]";
      } else {
        out[key] = maskSensitiveJson(val, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

/**
 * Nettoie un payload navigateur (supprime emails, téléphones, inputs formulaires, query params).
 */
export function stripPiiFromClientPayload(
  value: unknown,
  depth = 0,
): unknown {
  if (depth > 6) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return stripPiiFromText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => stripPiiFromClientPayload(item, depth + 1));
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key) || /^(?:inputs|fields|values|body|query|search|params)$/i.test(key)) {
        out[key] = "[STRIPPED]";
      } else {
        out[key] = stripPiiFromClientPayload(val, depth + 1);
      }
    }
    return out;
  }

  return stripPiiFromText(String(value));
}

/**
 * Calcule une empreinte déterministe (FNV-1a 64-bit hex) sans dépendance plateforme.
 */
export function computeErrorFingerprint(parts: {
  source: string;
  functionName?: string | null;
  route?: string | null;
  message: string;
}): string {
  const normalized = [
    parts.source.trim(),
    (parts.functionName || "").trim(),
    (parts.route || "").trim(),
    maskSensitiveText(parts.message)
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>")
      .replace(/\b\d{4,}\b/g, "<num>")
      .slice(0, 240),
  ].join("|");

  let h1 = 0x811c9dc5;
  let h2 = 0xcbf29ce4;
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const hex2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${parts.source.trim()}:${hex1}${hex2}`;
}
