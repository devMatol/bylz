import { formatAmount } from "../../lib/utils";
import { cn } from "../../lib/utils";

interface AmountProps {
  value: number;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const sizeClasses = {
  sm: "text-sm sm:text-base font-semibold",
  md: "text-2xl sm:text-[28px] font-semibold font-heading leading-tight tracking-tight",
  lg: "text-[28px] sm:text-[32px] font-semibold font-heading leading-tight tracking-tight",
  xl: "text-4xl font-semibold font-heading leading-tight tracking-tight",
};

export function Amount({ value, size = "md", className }: AmountProps) {
  return (
    <span
      className={cn(
        "text-text tabular-nums",
        sizeClasses[size],
        className
      )}
    >
      {formatAmount(value)}
    </span>
  );
}
