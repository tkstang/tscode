import type { ReactNode } from "react";

export function HomeSubnav({
  label,
  children,
  action,
}: {
  label: string;
  children: ReactNode;
  action: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-b px-3 py-2 sm:px-5">
      <nav
        aria-label={label}
        className="flex min-w-0 items-center gap-1 overflow-x-auto text-xs font-medium [&>a]:shrink-0 [&>a]:rounded-md [&>a]:px-2.5 [&>a]:py-1.5 [&>a]:text-muted-foreground [&>a:hover]:bg-accent/50 [&>a[data-status=active]]:bg-accent [&>a[data-status=active]]:text-foreground"
      >
        {children}
      </nav>
      {action}
    </div>
  );
}
