import { useState, useEffect, type InputHTMLAttributes } from "react";
import { parseDecimalInput, sanitizeDecimalInput } from "../../lib/decimal";

interface DecimalInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange" | "min" | "max"> {
  value: number;
  onValueChange: (value: number) => void;
  allowNegative?: boolean;
  min?: number;
  max?: number;
  emptyWhenZero?: boolean;
}

function formatExternalValue(value: number, emptyWhenZero: boolean): string {
  if (!Number.isFinite(value)) return "";
  if (emptyWhenZero && value === 0) return "";
  return String(value);
}

export function DecimalInput({
  value,
  onValueChange,
  allowNegative = false,
  min,
  max,
  emptyWhenZero = false,
  onFocus,
  onBlur,
  ...rest
}: DecimalInputProps) {
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(() => formatExternalValue(value, emptyWhenZero));

  useEffect(() => {
    if (!focused) {
      setText(formatExternalValue(value, emptyWhenZero));
    }
  }, [value, emptyWhenZero, focused]);

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      value={text}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onChange={(e) => {
        const cleaned = sanitizeDecimalInput(e.target.value, { allowNegative });
        setText(cleaned);
        if (cleaned === "") {
          onValueChange(0);
          return;
        }
        const parsed = parseDecimalInput(cleaned, { allowNegative, min, max });
        if (parsed !== null) {
          onValueChange(parsed);
        }
      }}
      onBlur={(e) => {
        setFocused(false);
        const parsed = parseDecimalInput(text, { allowNegative, min, max });
        const finalVal = parsed !== null ? parsed : 0;
        if (finalVal !== value) {
          onValueChange(finalVal);
        }
        setText(formatExternalValue(finalVal, emptyWhenZero));
        onBlur?.(e);
      }}
    />
  );
}
