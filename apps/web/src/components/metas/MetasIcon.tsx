// Custom (tkstang/metas-view): the one icon for Metas, the same shape and color as the project's.
import { BoxesIcon } from "lucide-react";

import { cn } from "~/lib/utils";

export function MetasIcon({ className }: { readonly className?: string | undefined }) {
  return <BoxesIcon aria-hidden className={cn(className, "text-metas")} />;
}
