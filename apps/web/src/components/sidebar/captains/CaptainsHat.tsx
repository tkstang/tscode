// Custom (tkstang/captains-list): the captain's hat.
import type { ComponentProps } from "react";

export function HatIcon(props: ComponentProps<"svg">) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M7 12.5 3.5 9.5C3 6.5 7 4 12 4s9 2.5 8.5 5.5L17 12.5Z" />
      <path d="M7 12.5V16h10v-3.5" />
      <path
        fill="currentColor"
        d="M7 16c-1.5.8-2.5 1.7-3 3 2.5-.8 5-1.2 8-1.2s5.5.4 8 1.2c-.5-1.3-1.5-2.2-3-3"
      />
      <path d="M12 7.3v2.2" strokeWidth="2.4" />
    </svg>
  );
}
