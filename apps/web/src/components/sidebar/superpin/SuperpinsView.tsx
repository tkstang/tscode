/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { PinIcon } from "lucide-react";

export function SuperpinIcon({ className }: { readonly className?: string }) {
  return <PinIcon className={className} fill="currentColor" />;
}

export function SuperpinsEmpty() {
  return <span>No superpins in this Space</span>;
}
