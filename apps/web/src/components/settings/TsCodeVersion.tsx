/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/two-versions): this build replaces T3's screens but not T3, so the two can differ
// after an update. See apps/tscode-docs/docs/maintainer/features/two-versions.md.
import { useAtomValue } from "@effect/atom-react";
import { TriangleAlertIcon } from "lucide-react";
import { useEffect } from "react";

import { APP_VERSION } from "../../branding";
import { useDesktopUpdateState } from "../../state/desktopUpdate";
import { primaryServerConfigAtom } from "../../state/server";
import { toastManager } from "../ui/toast";

/** Set by fork/build.sh. Empty in development and tests, where there is no build to compare. */
const BUILD_COMMIT: string = import.meta.env.VITE_TS_CODE_COMMIT ?? "";

/** T3's own version: the desktop app's, or in a browser the server's. */
export function useT3Version(): string | null {
  const desktop = useDesktopUpdateState()?.currentVersion;
  const server = useAtomValue(primaryServerConfigAtom)?.environment.serverVersion;
  return (window.desktopBridge ? desktop : server) ?? null;
}

/** A nightly by its number, as in 6805. */
const short = (version: string) => /-nightly\.\d+\.(\d+)$/.exec(version)?.[1] ?? version;

function mismatch(t3Version: string | null) {
  if (BUILD_COMMIT === "" || t3Version === null || t3Version === APP_VERSION) return null;
  return {
    title: `TS Code is for ${short(APP_VERSION)}, but T3 is on ${short(t3Version)}`,
    description:
      "This goes away once the matching build is installed. If something breaks until then, View › Restore Bundled Frontend always matches.",
  };
}

export function TsCodeVersion() {
  const problem = mismatch(useT3Version());
  return (
    <span className="flex flex-col gap-1" data-custom="ts-code-version">
      <span className="inline-flex items-baseline gap-2">
        <span>TS Code</span>
        <code className="text-2xs font-medium text-muted-foreground">
          {BUILD_COMMIT || "development"} · built for {APP_VERSION}
        </code>
      </span>
      {problem ? (
        <span role="alert" className="flex gap-1.5 text-xs font-normal text-warning-foreground">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {problem.title}. {problem.description}
          </span>
        </span>
      ) : null}
    </span>
  );
}

/** Says so once per start, since an update restarts the app and changes nothing you can see. */
export function TsCodeVersionNotice() {
  const problem = mismatch(useT3Version());
  const title = problem?.title;
  const description = problem?.description;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the desktop app and server report their version after this mounts
  useEffect(() => {
    if (title === undefined) return;
    toastManager.add({ id: "ts-code-version", type: "warning", title, description, timeout: 0 });
  }, [title, description]);
  return null;
}
