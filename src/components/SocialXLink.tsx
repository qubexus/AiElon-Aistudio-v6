import React from "react";
import { useApp } from "../context/AppContext";

export const ASK_ELON_X_URL = "https://x.com/union_ask_elon";

interface SocialXLinkProps {
  className?: string;
  iconClassName?: string;
  forceDarkSurface?: boolean;
}

export const SocialXLink: React.FC<SocialXLinkProps> = ({
  className = "",
  iconClassName = "w-5 h-5",
  forceDarkSurface = false,
}) => {
  const { t } = useApp();
  const label = t("socialXLinkAriaLabel");

  const themeColors = forceDarkSurface
    ? "text-white/85 hover:text-[#FF7A18]"
    : "text-[#0F172A] dark:text-white/90 hover:text-[#FF7A18] dark:hover:text-[#FF7A18]";

  return (
    <a
      href={ASK_ELON_X_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center p-1.5 rounded-lg transition-colors duration-150 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A18]/60 ${themeColors} ${className}`.trim()}
    >
      <svg
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className={iconClassName}
      >
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    </a>
  );
};
