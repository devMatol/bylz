import { Link } from "react-router-dom";

interface LogoProps {
  variant?: "gradient" | "white" | "navy" | "icon";
  className?: string;
  height?: number;
  showText?: boolean;
  to?: string;
  onClick?: () => void;
}

export function Logo({
  variant = "gradient",
  className = "",
  height = 42,
  showText = true,
  to = "/",
  onClick,
}: LogoProps) {
  if (showText && variant !== "icon") {
    if (variant === "white") {
      return (
        <Link
          to={to}
          onClick={onClick}
          className={`inline-flex items-center min-h-[44px] gap-3 group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-lg select-none ${className}`}
        >
          <img
            src="/bylz-logo-white.svg"
            alt="Bylz"
            style={{ height: `${height}px` }}
            className="w-auto object-contain"
          />
        </Link>
      );
    }

    const lightSrc = variant === "navy" ? "/bylz-logo-navy.svg" : "/bylz-logo-gradient.svg";
    return (
      <Link
        to={to}
        onClick={onClick}
        className={`inline-flex items-center min-h-[44px] gap-3 group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-lg select-none ${className}`}
      >
        <img
          src={lightSrc}
          alt="Bylz"
          style={{ height: `${height}px` }}
          className="w-auto object-contain dark:hidden"
        />
        <img
          src="/bylz-logo-white.svg"
          alt="Bylz"
          style={{ height: `${height}px` }}
          className="w-auto object-contain hidden dark:block"
        />
      </Link>
    );
  }

  const iconSrc = variant === "white" ? "/bylz-icon-white.svg" : "/bylz-icon-gradient.svg";

  return (
    <Link
      to={to}
      onClick={onClick}
      className={`inline-flex items-center min-h-[44px] gap-3 group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-lg select-none ${className}`}
    >
      <img
        src={iconSrc}
        alt="Bylz"
        style={{ height: `${height}px` }}
        className="w-auto object-contain"
      />
    </Link>
  );
}
