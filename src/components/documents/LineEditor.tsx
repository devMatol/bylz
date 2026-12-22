import { useState, useRef, useEffect, type KeyboardEvent } from "react";
import { Plus, Trash2, GripVertical, Search, Heading2, MessageSquareText } from "lucide-react";
import { cn } from "../../lib/utils";
import type { CatalogItem, ItemNature, LineType, VatRegime } from "../../types/database";
import type { LineInput, DiscountType } from "../../lib/api";
import { computeLineAmounts, isItemLine, normalizeLineType } from "../../lib/pricing";
import { formatAmount } from "../../lib/utils";
import { DecimalInput } from "../ui/DecimalInput";

const VAT_RATES = [20, 10, 5.5, 2.1, 0];

interface LineEditorProps {
  lines: LineInput[];
  onChange: (lines: LineInput[]) => void;
  catalog: CatalogItem[];
  allowNegativePrice?: boolean;
  compact?: boolean;
  vatRegime?: VatRegime;
}

export function LineEditor({
  lines,
  onChange,
  catalog,
  allowNegativePrice = false,
  compact = false,
  vatRegime = "franchise",
}: LineEditorProps) {
  const showVat = vatRegime === "vat";
  function update(idx: number, patch: Partial<LineInput>) {
    onChange(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }
  function remove(idx: number) {
    onChange(
      lines
        .filter((_, i) => i !== idx)
        .map((l, i) => ({ ...l, position: i }))
    );
  }
  function add(lineType: LineType = "item") {
    onChange([
      ...lines,
      {
        line_type: lineType,
        catalog_item_id: null,
        description: "",
        quantity: lineType === "item" ? 1 : 0,
        unit_price: 0,
        vat_rate: lineType === "item" ? (showVat ? 20 : 0) : 0,
        discount_type: null,
        discount_value: 0,
        nature: "service",
        position: lines.length,
      },
    ]);
  }
  function move(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= lines.length) return;
    const copy = [...lines];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChange(copy.map((l, i) => ({ ...l, position: i })));
  }

  return (
    <div className="flex flex-col">
      {/* Header row (desktop full-width xl only, >=1280px, skipped when compact) */}
      {!compact && lines.some(isItemLine) && (
        <div
          className={cn(
            "hidden xl:grid w-full gap-1.5 px-1 pb-2 text-xs font-semibold text-muted uppercase tracking-wide",
            showVat
              ? "grid-cols-[18px_minmax(140px,1fr)_52px_80px_98px_60px_68px_76px_76px_24px]"
              : "grid-cols-[18px_minmax(160px,1fr)_58px_88px_108px_74px_88px_24px]"
          )}
          style={{ letterSpacing: "0.04em" }}
        >
          <span />
          <span>Description</span>
          <span className="text-center">Qté</span>
          <span className="text-right">P.U. HT</span>
          <span className="text-center">Remise</span>
          {showVat && <span className="text-center">TVA</span>}
          <span className="text-center">Nature</span>
          <span className="text-right">Total HT</span>
          {showVat && <span className="text-right">Total TTC</span>}
          <span />
        </div>
      )}

      {lines.map((line, idx) => {
        const lineType = normalizeLineType(line.line_type);
        if (lineType !== "item") {
          return (
            <RubriqueRow
              key={idx}
              line={line}
              lineType={lineType}
              onChange={(patch) => update(idx, patch)}
              onRemove={() => remove(idx)}
              onUp={() => move(idx, -1)}
              onDown={() => move(idx, 1)}
              canUp={idx > 0}
              canDown={idx < lines.length - 1}
            />
          );
        }

        return (
          <LineRow
            key={idx}
            line={line}
            catalog={catalog}
            allowNegativePrice={allowNegativePrice}
            compact={compact}
            vatRegime={vatRegime}
            onChange={(patch) => update(idx, patch)}
            onRemove={() => remove(idx)}
            onUp={() => move(idx, -1)}
            onDown={() => move(idx, 1)}
            canUp={idx > 0}
            canDown={idx < lines.length - 1}
          />
        );
      })}

      <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => add("item")}
          className="border-2 border-dashed border-border rounded-card py-2.5 px-3 text-sm text-text hover:border-primary/50 hover:text-primary transition-colors flex items-center justify-center gap-2 font-medium"
        >
          <Plus className="w-4 h-4" />
          Ajouter une ligne
        </button>
        <button
          type="button"
          onClick={() => add("section")}
          className="border border-dashed border-border rounded-card py-2.5 px-3 text-sm text-muted hover:border-primary/50 hover:text-primary transition-colors flex items-center justify-center gap-2"
        >
          <Heading2 className="w-4 h-4" />
          Titre de section
        </button>
        <button
          type="button"
          onClick={() => add("comment")}
          className="border border-dashed border-border rounded-card py-2.5 px-3 text-sm text-muted hover:border-primary/50 hover:text-primary transition-colors flex items-center justify-center gap-2"
        >
          <MessageSquareText className="w-4 h-4" />
          Commentaire
        </button>
      </div>
    </div>
  );
}

function RubriqueRow({
  line,
  lineType,
  onChange,
  onRemove,
  onUp,
  onDown,
  canUp,
  canDown,
}: {
  line: LineInput;
  lineType: "section" | "comment";
  onChange: (patch: Partial<LineInput>) => void;
  onRemove: () => void;
  onUp: () => void;
  onDown: () => void;
  canUp: boolean;
  canDown: boolean;
}) {
  const isSection = lineType === "section";
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 py-3 px-2 border-t border-border",
        isSection ? "bg-surface-hover/50" : "bg-bg/40"
      )}
    >
      <div className="flex flex-col items-center gap-0.5 pt-1 shrink-0">
        <button
          type="button"
          onClick={onUp}
          disabled={!canUp}
          className="text-muted hover:text-text disabled:opacity-30 transition-colors"
          aria-label="Monter"
        >
          <GripVertical className="w-3.5 h-3.5 rotate-180" />
        </button>
        <button
          type="button"
          onClick={onDown}
          disabled={!canDown}
          className="text-muted hover:text-text disabled:opacity-30 transition-colors"
          aria-label="Descendre"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold",
              isSection
                ? "bg-primary/15 text-primary"
                : "bg-surface-hover text-muted border border-border"
            )}
          >
            {isSection ? <Heading2 className="w-3 h-3" /> : <MessageSquareText className="w-3 h-3" />}
            {isSection ? "Titre de section" : "Commentaire"}
          </span>
          <span className="text-[11px] text-muted">Texte libre (exclu des totaux et de la TVA)</span>
        </div>

        {isSection ? (
          <input
            type="text"
            value={line.description}
            onChange={(e) => onChange({ description: e.target.value })}
            placeholder="Ex : Main d'oeuvre et diagnostic"
            className="w-full h-9 rounded bg-bg border border-border px-3 text-sm font-semibold text-text placeholder:text-muted input-focus"
          />
        ) : (
          <textarea
            rows={2}
            value={line.description}
            onChange={(e) => onChange({ description: e.target.value })}
            placeholder="Commentaire libre affiché dans le document…"
            className="w-full rounded bg-bg border border-border px-3 py-2 text-sm text-text placeholder:text-muted input-focus resize-y"
          />
        )}
      </div>

      <button
        type="button"
        onClick={onRemove}
        className="text-muted hover:text-danger transition-colors flex items-center justify-center pt-2 shrink-0"
        aria-label="Supprimer la rubrique"
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );
}

interface LineRowProps {
  line: LineInput;
  catalog: CatalogItem[];
  allowNegativePrice: boolean;
  compact: boolean;
  vatRegime: VatRegime;
  onChange: (patch: Partial<LineInput>) => void;
  onRemove: () => void;
  onUp: () => void;
  onDown: () => void;
  canUp: boolean;
  canDown: boolean;
}

function LineRow({
  line,
  catalog,
  allowNegativePrice,
  compact,
  vatRegime,
  onChange,
  onRemove,
  onUp,
  onDown,
  canUp,
  canDown,
}: LineRowProps) {
  const [showCombo, setShowCombo] = useState(false);
  const [query, setQuery] = useState("");
  const comboDesktopRef = useRef<HTMLDivElement>(null);
  const comboMobileRef = useRef<HTMLDivElement>(null);
  const showVat = vatRegime === "vat";
  const computed = computeLineAmounts(line, vatRegime);
  const total = computed.net_ht;
  const totalTtc = computed.net_ttc;
  const activeDiscountType: DiscountType = line.discount_type === "amount" ? "amount" : "percent";
  const discountVal = Number(line.discount_value) || 0;

  useEffect(() => {
    if (!showCombo) return;
    function onClick(e: MouseEvent) {
      const isInside =
        (comboDesktopRef.current && comboDesktopRef.current.contains(e.target as Node)) ||
        (comboMobileRef.current && comboMobileRef.current.contains(e.target as Node));
      if (!isInside) {
        setShowCombo(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [showCombo]);

  const filtered = query
    ? catalog.filter((c) =>
        c.description.toLowerCase().includes(query.toLowerCase())
      )
    : catalog;

  function selectCatalogItem(c: CatalogItem) {
    onChange({
      line_type: "item",
      catalog_item_id: c.id,
      description: c.description,
      unit_price: Number(c.unit_price),
      nature: c.nature,
      vat_rate: showVat ? (c.vat_rate !== undefined && c.vat_rate !== null ? Number(c.vat_rate) : 20) : 0,
    });
    setShowCombo(false);
    setQuery("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && showCombo && filtered.length > 0) {
      e.preventDefault();
      selectCatalogItem(filtered[0]);
    }
  }

  return (
    <>
      {/* Desktop full-width: single-row grid (>=1280px, skipped when compact) */}
      {!compact && (
      <div
        className={cn(
          "hidden xl:grid w-full gap-1.5 items-center py-4 border-t border-border",
          showVat
            ? "grid-cols-[18px_minmax(140px,1fr)_52px_80px_98px_60px_68px_76px_76px_24px]"
            : "grid-cols-[18px_minmax(160px,1fr)_58px_88px_108px_74px_88px_24px]"
        )}
      >
        {/* Drag handle */}
        <div className="flex flex-col items-center gap-0.5">
          <button
            type="button"
            onClick={onUp}
            disabled={!canUp}
            className="text-muted hover:text-text disabled:opacity-30 transition-colors"
            aria-label="Monter"
          >
            <GripVertical className="w-3.5 h-3.5 rotate-180" />
          </button>
          <button
            type="button"
            onClick={onDown}
            disabled={!canDown}
            className="text-muted hover:text-text disabled:opacity-30 transition-colors"
            aria-label="Descendre"
          >
            <GripVertical className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Description combobox */}
        <div ref={comboDesktopRef} className="relative">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted pointer-events-none" />
            <input
              type="text"
              value={line.description}
              onChange={(e) => {
                onChange({ description: e.target.value, catalog_item_id: null });
                setQuery(e.target.value);
                setShowCombo(true);
              }}
              onFocus={() => setShowCombo(true)}
              onKeyDown={onKeyDown}
              placeholder="Description ou rechercher…"
              className="w-full h-9 rounded bg-bg border border-border pl-8 pr-3 text-sm text-text placeholder:text-muted input-focus"
            />
          </div>
          {showCombo && (
            <div className="absolute z-30 mt-1 w-full bg-surface border border-border rounded-card shadow-lg max-h-48 overflow-y-auto">
              {filtered.length === 0 ? (
                <div className="px-3 py-2 text-sm text-muted">
                  Aucune prestation trouvée
                </div>
              ) : (
                filtered.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selectCatalogItem(c)}
                    className="w-full text-left px-3 py-2 hover:bg-surface-hover flex justify-between items-center"
                  >
                    <span className="text-sm text-text truncate">
                      {c.description}
                    </span>
                    <span className="text-xs text-muted ml-2">
                      {formatAmount(Number(c.unit_price))}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Qté */}
        <DecimalInput
          min={0}
          value={line.quantity}
          onValueChange={(v) => onChange({ quantity: v })}
          className="w-full h-9 rounded bg-bg border border-border px-2 text-sm text-text text-right tabular-nums input-focus"
        />

        {/* P.U. HT */}
        <div className="relative">
          <DecimalInput
            allowNegative={allowNegativePrice}
            min={allowNegativePrice ? undefined : 0}
            value={line.unit_price}
            onValueChange={(v) => onChange({ unit_price: v })}
            className={cn(
              "w-full h-9 rounded bg-bg border border-border px-2 pr-5 text-sm text-text text-right tabular-nums input-focus",
              allowNegativePrice && line.unit_price < 0 && "text-danger"
            )}
          />
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted pointer-events-none">€</span>
        </div>

        {/* Remise ligne */}
        <div className="flex items-center gap-1">
          <DecimalInput
            min={0}
            max={activeDiscountType === "percent" ? 100 : undefined}
            emptyWhenZero
            value={discountVal}
            placeholder="0"
            aria-label="Remise ligne"
            onValueChange={(v) => {
              const clamped = Math.max(0, v);
              onChange({
                discount_type: clamped > 0 ? activeDiscountType : null,
                discount_value: clamped,
              });
            }}
            className="w-full h-9 rounded bg-bg border border-border px-1.5 text-sm text-text text-right tabular-nums input-focus"
          />
          <button
            type="button"
            onClick={() => {
              const nextType: DiscountType = activeDiscountType === "percent" ? "amount" : "percent";
              onChange({
                discount_type: discountVal > 0 ? nextType : nextType,
                discount_value: discountVal,
              });
            }}
            title="Basculer entre pourcentage (%) et montant (€)"
            className="h-9 px-2 rounded bg-surface-hover border border-border text-xs font-semibold text-text hover:border-primary/40 transition-colors shrink-0"
          >
            {activeDiscountType === "percent" ? "%" : "€"}
          </button>
        </div>

        {/* Taux TVA (si assujetti) */}
        {showVat && (
          <select
            aria-label="Taux de TVA"
            value={computed.vat_rate}
            onChange={(e) => onChange({ vat_rate: parseFloat(e.target.value) })}
            className="w-full h-9 rounded bg-bg border border-border px-1 text-xs text-text text-right tabular-nums input-focus"
          >
            {VAT_RATES.map((r) => (
              <option key={r} value={r}>
                {r}%
              </option>
            ))}
          </select>
        )}

        {/* Nature badge */}
        <NatureBadge nature={line.nature} locked={!!line.catalog_item_id} onChange={(n) => onChange({ nature: n })} />

        {/* Total HT */}
        <span
          className={cn(
            "text-xs tabular-nums text-right font-semibold overflow-hidden text-ellipsis whitespace-nowrap",
            total > 0 ? "text-text" : "text-muted"
          )}
        >
          {formatAmount(total)}
        </span>

        {/* Total TTC (si assujetti) */}
        {showVat && (
          <span
            className={cn(
              "text-xs tabular-nums text-right font-semibold overflow-hidden text-ellipsis whitespace-nowrap",
              totalTtc > 0 ? "text-primary" : "text-muted"
            )}
          >
            {formatAmount(totalTtc)}
          </span>
        )}

        {/* Delete */}
        <button
          type="button"
          onClick={onRemove}
          className="text-muted hover:text-danger transition-colors flex items-center justify-center"
          aria-label="Supprimer la ligne"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
      )}

      {/* Mobile, Tablet & Compact side-by-side card layout */}
      <div className={cn("border-t border-border py-4 flex flex-col gap-3", !compact && "xl:hidden")}>
        <div ref={comboMobileRef} className="relative">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted pointer-events-none" />
            <input
              type="text"
              value={line.description}
              onChange={(e) => {
                onChange({ description: e.target.value, catalog_item_id: null });
                setQuery(e.target.value);
                setShowCombo(true);
              }}
              onFocus={() => setShowCombo(true)}
              onKeyDown={onKeyDown}
              placeholder="Description ou rechercher…"
              className="w-full h-9 rounded bg-bg border border-border pl-8 pr-3 text-sm text-text placeholder:text-muted input-focus"
            />
          </div>
          {showCombo && (
            <div className="absolute z-30 mt-1 w-full bg-surface border border-border rounded-card shadow-lg max-h-48 overflow-y-auto">
              {filtered.length === 0 ? (
                <div className="px-3 py-2 text-sm text-muted">
                  Aucune prestation trouvée
                </div>
              ) : (
                filtered.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selectCatalogItem(c)}
                    className="w-full text-left px-3 py-2 hover:bg-surface-hover flex justify-between items-center"
                  >
                    <span className="text-sm text-text truncate">
                      {c.description}
                    </span>
                    <span className="text-xs text-muted ml-2">
                      {formatAmount(Number(c.unit_price))}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:items-end">
          <MobileField label="Qté">
            <DecimalInput
              min={0}
              value={line.quantity}
              onValueChange={(v) => onChange({ quantity: v })}
              className="w-full h-9 rounded bg-bg border border-border px-2 text-sm text-text text-right tabular-nums input-focus"
            />
          </MobileField>
          <MobileField label="P.U. HT">
            <div className="relative">
              <DecimalInput
                allowNegative={allowNegativePrice}
                min={allowNegativePrice ? undefined : 0}
                value={line.unit_price}
                onValueChange={(v) => onChange({ unit_price: v })}
                className={cn(
                  "w-full h-9 rounded bg-bg border border-border px-2 pr-5 text-sm text-text text-right tabular-nums input-focus",
                  allowNegativePrice && line.unit_price < 0 && "text-danger"
                )}
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted pointer-events-none">€</span>
            </div>
          </MobileField>
          <MobileField label="Remise">
            <div className="flex items-center gap-1">
              <DecimalInput
                min={0}
                max={activeDiscountType === "percent" ? 100 : undefined}
                emptyWhenZero
                value={discountVal}
                placeholder="0"
                aria-label="Remise ligne"
                data-testid="line-discount-input"
                onValueChange={(v) => {
                  const clamped = Math.max(0, v);
                  onChange({
                    discount_type: clamped > 0 ? activeDiscountType : null,
                    discount_value: clamped,
                  });
                }}
                className="w-full h-9 rounded bg-bg border border-border px-2 text-sm text-text text-right tabular-nums input-focus"
              />
              <button
                type="button"
                data-testid="line-discount-toggle"
                onClick={() => {
                  const nextType: DiscountType = activeDiscountType === "percent" ? "amount" : "percent";
                  onChange({ discount_type: nextType, discount_value: discountVal });
                }}
                title="Basculer entre pourcentage (%) et montant (€)"
                className="h-9 px-2.5 rounded bg-surface-hover border border-border text-xs font-semibold text-text hover:border-primary/40 transition-colors shrink-0"
              >
                {activeDiscountType === "percent" ? "%" : "€"}
              </button>
            </div>
          </MobileField>
          {showVat && (
            <MobileField label="TVA">
              <select
                value={computed.vat_rate}
                onChange={(e) => onChange({ vat_rate: parseFloat(e.target.value) })}
                className="w-full h-9 rounded bg-bg border border-border px-2 text-sm text-text input-focus"
              >
                {VAT_RATES.map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </select>
            </MobileField>
          )}
          <MobileField label="Nature">
            <NatureBadge nature={line.nature} locked={!!line.catalog_item_id} onChange={(n) => onChange({ nature: n })} />
          </MobileField>
          <MobileField label="Total HT">
            <span
              className={cn(
                "h-9 flex items-center justify-end text-sm tabular-nums font-semibold",
                total > 0 ? "text-text" : "text-muted"
              )}
            >
              {formatAmount(total)}
            </span>
          </MobileField>
          {showVat && (
            <MobileField label="Total TTC">
              <span
                className={cn(
                  "h-9 flex items-center justify-end text-sm tabular-nums font-semibold",
                  totalTtc > 0 ? "text-primary" : "text-muted"
                )}
              >
                {formatAmount(totalTtc)}
              </span>
            </MobileField>
          )}
        </div>

        <div className="flex justify-between items-center">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={onUp}
              disabled={!canUp}
              className="p-1.5 rounded bg-surface-hover text-muted hover:text-text disabled:opacity-30 transition-colors"
              aria-label="Monter"
            >
              <GripVertical className="w-3.5 h-3.5 rotate-180" />
            </button>
            <button
              type="button"
              onClick={onDown}
              disabled={!canDown}
              className="p-1.5 rounded bg-surface-hover text-muted hover:text-text disabled:opacity-30 transition-colors"
              aria-label="Descendre"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={onRemove}
            className="p-1.5 rounded bg-surface-hover text-muted hover:text-danger transition-colors"
            aria-label="Supprimer la ligne"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
}

function MobileField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      {children}
    </div>
  );
}

function NatureBadge({
  nature,
  locked,
  onChange,
}: {
  nature: ItemNature;
  locked: boolean;
  onChange: (n: ItemNature) => void;
}) {
  const isService = nature === "service";
  const base = "rounded-full h-7 px-3 text-xs font-medium flex items-center justify-center transition-colors";
  const color = isService
    ? "text-[var(--accent)]"
    : "text-[var(--warning)]";
  const bg = isService
    ? "color-mix(in srgb, var(--accent) 15%, transparent)"
    : "color-mix(in srgb, var(--warning) 15%, transparent)";
  const label = isService ? "Service" : "March.";
  if (locked) {
    return (
      <span className={cn(base, color)} style={{ backgroundColor: bg }}>
        {label}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onChange(isService ? "goods" : "service")}
      title="Cliquer pour changer : Service ↔ Marchandise"
      className={cn(base, color, "cursor-pointer hover:opacity-80")}
      style={{ backgroundColor: bg }}
    >
      {label}
    </button>
  );
}
