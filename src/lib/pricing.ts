import type { VatRegime, LineType } from "../types/database";

export type DiscountType = "percent" | "amount" | null;

export function normalizeLineType(value: unknown): LineType {
  if (value === "section" || value === "comment") return value;
  return "item";
}

export function isItemLine(line: { line_type?: unknown } | null | undefined): boolean {
  return normalizeLineType(line?.line_type) === "item";
}

export interface PricingLineInput {
  line_type?: LineType;
  quantity: number;
  unit_price: number;
  vat_rate?: number | null;
  discount_type?: DiscountType;
  discount_value?: number | null;
}

export interface GlobalDiscountInput {
  discount_type?: DiscountType;
  discount_value?: number | null;
}

export interface ComputedLine {
  gross_ht: number;
  discount_type: DiscountType;
  discount_value: number;
  discount_ht: number;
  net_ht: number;
  vat_rate: number;
  vat_amount: number;
  net_ttc: number;
}

export interface VatBreakdownBucket {
  vat_rate: number;
  base_before_global_discount: number;
  global_discount_allocated: number;
  taxable_base: number;
  vat_amount: number;
}

export interface ComputedTotals {
  lines: ComputedLine[];
  gross_ht: number;
  line_discounts_ht: number;
  subtotal_ht_before_global_discount: number;
  global_discount_type: DiscountType;
  global_discount_value: number;
  global_discount_ht: number;
  total_discount_ht: number;
  total_ht: number;
  total_vat: number;
  total_ttc: number;
  vat_breakdown: VatBreakdownBucket[];
}

export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const rounded = Math.round((n + Math.sign(n || 1) * Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function normalizeDiscountType(value: unknown): DiscountType {
  if (value === "percent" || value === "amount") return value;
  return null;
}

export function resolveLineVatRate(
  rawRate: number | null | undefined,
  vatRegime: VatRegime
): number {
  if (vatRegime === "franchise") return 0;
  if (rawRate === undefined || rawRate === null || Number.isNaN(Number(rawRate))) {
    return 20;
  }
  const n = Number(rawRate);
  return n < 0 ? 0 : n;
}

export function computeLineAmounts(
  line: PricingLineInput,
  vatRegime: VatRegime
): ComputedLine {
  if (!isItemLine(line)) {
    return {
      gross_ht: 0,
      discount_type: null,
      discount_value: 0,
      discount_ht: 0,
      net_ht: 0,
      vat_rate: 0,
      vat_amount: 0,
      net_ttc: 0,
    };
  }
  const qty = Number(line.quantity) || 0;
  const unitPrice = Number(line.unit_price) || 0;
  const gross_ht = round2(qty * unitPrice);
  const sign = gross_ht < 0 ? -1 : 1;
  const absGross = Math.abs(gross_ht);

  const discount_type = normalizeDiscountType(line.discount_type);
  const rawVal = Number(line.discount_value);
  const cleanVal = Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 0;

  let discountAbs = 0;
  let effectiveVal = 0;
  if (discount_type === "percent" && cleanVal > 0) {
    effectiveVal = Math.min(100, cleanVal);
    discountAbs = round2((absGross * effectiveVal) / 100);
  } else if (discount_type === "amount" && cleanVal > 0) {
    effectiveVal = round2(cleanVal);
    discountAbs = Math.min(absGross, effectiveVal);
  }

  const discount_ht = round2(sign * discountAbs);
  const net_ht = round2(gross_ht - discount_ht);
  const vat_rate = resolveLineVatRate(line.vat_rate, vatRegime);
  const vat_amount = vatRegime === "franchise" ? 0 : round2((net_ht * vat_rate) / 100);
  const net_ttc = round2(net_ht + vat_amount);

  return {
    gross_ht,
    discount_type: discountAbs > 0 ? discount_type : discount_type,
    discount_value: effectiveVal,
    discount_ht,
    net_ht,
    vat_rate,
    vat_amount,
    net_ttc,
  };
}

export function computeDocumentTotals(
  lines: PricingLineInput[],
  vatRegime: VatRegime,
  globalDiscount?: GlobalDiscountInput | null
): ComputedTotals {
  const computedLines = lines.map((l) => computeLineAmounts(l, vatRegime));

  const gross_ht = round2(computedLines.reduce((s, l) => s + l.gross_ht, 0));
  const line_discounts_ht = round2(computedLines.reduce((s, l) => s + l.discount_ht, 0));
  const subtotal_ht_before_global_discount = round2(
    computedLines.reduce((s, l) => s + l.net_ht, 0)
  );

  const docSign = subtotal_ht_before_global_discount < 0 ? -1 : 1;
  const absSub = Math.abs(subtotal_ht_before_global_discount);

  const global_discount_type = normalizeDiscountType(globalDiscount?.discount_type);
  const rawGlobalVal = Number(globalDiscount?.discount_value);
  const cleanGlobalVal = Number.isFinite(rawGlobalVal) && rawGlobalVal > 0 ? rawGlobalVal : 0;

  let globalDiscountAbs = 0;
  let effectiveGlobalVal = 0;
  if (global_discount_type === "percent" && cleanGlobalVal > 0) {
    effectiveGlobalVal = Math.min(100, cleanGlobalVal);
    globalDiscountAbs = round2((absSub * effectiveGlobalVal) / 100);
  } else if (global_discount_type === "amount" && cleanGlobalVal > 0) {
    effectiveGlobalVal = round2(cleanGlobalVal);
    globalDiscountAbs = Math.min(absSub, effectiveGlobalVal);
  }

  const global_discount_ht = round2(docSign * globalDiscountAbs);
  const total_ht = round2(subtotal_ht_before_global_discount - global_discount_ht);
  const total_discount_ht = round2(line_discounts_ht + global_discount_ht);

  // Group net HT of item lines only by VAT rate for EN 16931 compliant breakdown
  const bucketMap = new Map<number, number>();
  lines.forEach((rawLine, idx) => {
    if (!isItemLine(rawLine)) return;
    const l = computedLines[idx];
    const rate = vatRegime === "franchise" ? 0 : l.vat_rate;
    bucketMap.set(rate, round2((bucketMap.get(rate) || 0) + l.net_ht));
  });

  const entries = Array.from(bucketMap.entries()).sort((a, b) => b[0] - a[0]);
  const vat_breakdown: VatBreakdownBucket[] = [];

  if (entries.length > 0) {
    let allocatedSum = 0;
    let largestIdx = 0;
    let largestAbs = -1;

    const rawBuckets = entries.map(([rate, base], idx) => {
      if (Math.abs(base) > largestAbs) {
        largestAbs = Math.abs(base);
        largestIdx = idx;
      }
      const alloc =
        absSub > 0 && global_discount_ht !== 0
          ? round2((global_discount_ht * Math.abs(base)) / absSub)
          : 0;
      allocatedSum = round2(allocatedSum + alloc);
      return { rate, base, alloc };
    });

    // Adjust rounding residual on largest bucket so sum(alloc) === global_discount_ht
    if (global_discount_ht !== 0 && rawBuckets.length > 0) {
      const residual = round2(global_discount_ht - allocatedSum);
      if (residual !== 0) {
        rawBuckets[largestIdx].alloc = round2(rawBuckets[largestIdx].alloc + residual);
      }
    }

    for (const b of rawBuckets) {
      const taxable_base = round2(b.base - b.alloc);
      const vat_amount =
        vatRegime === "franchise" ? 0 : round2((taxable_base * b.rate) / 100);
      vat_breakdown.push({
        vat_rate: b.rate,
        base_before_global_discount: b.base,
        global_discount_allocated: b.alloc,
        taxable_base,
        vat_amount,
      });
    }
  }

  const total_vat =
    vatRegime === "franchise"
      ? 0
      : round2(vat_breakdown.reduce((s, b) => s + b.vat_amount, 0));
  const total_ttc = round2(total_ht + total_vat);

  return {
    lines: computedLines,
    gross_ht,
    line_discounts_ht,
    subtotal_ht_before_global_discount,
    global_discount_type,
    global_discount_value: effectiveGlobalVal,
    global_discount_ht,
    total_discount_ht,
    total_ht,
    total_vat,
    total_ttc,
    vat_breakdown,
  };
}
