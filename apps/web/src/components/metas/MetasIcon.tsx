// Custom (tkstang/metas-view): the one icon for Metas. Its own drawing isn't published yet, so Git
// ignores it and fork/build.sh copies it into ./private. A build without it shows the boxes.
import { BoxesIcon } from "lucide-react";

import { cn } from "~/lib/utils";

const drawings = import.meta.glob<string>("./private/metas-on-*.svg", {
  eager: true,
  import: "default",
  query: "?raw",
});

const pathsOn = (theme: "light" | "dark") =>
  [
    ...(drawings[`./private/metas-on-${theme}.svg`] ?? "").matchAll(
      /<path fill="([^"]+)" d="([^"]+)"/g,
    ),
  ].map(([, fill, d]) => <path key={d} fill={fill} d={d} />);
const onLight = pathsOn("light");
const onDark = pathsOn("dark");

export function MetasIcon({ className }: { readonly className?: string | undefined }) {
  if (onLight.length === 0 || onDark.length === 0)
    return <BoxesIcon aria-hidden className={cn(className, "text-metas")} />;
  return (
    <>
      <svg aria-hidden viewBox="0 0 16 16" className={cn(className, "dark:hidden")}>
        {onLight}
      </svg>
      <svg aria-hidden viewBox="0 0 16 16" className={cn(className, "hidden dark:block")}>
        {onDark}
      </svg>
    </>
  );
}
