import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { msg, T, useGT, useMessages } from "gt-react";

import { APP_VERSION } from "../../branding";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { InlineButton } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { TsCodeVersion, useT3Version } from "./TsCodeVersion";

export function AboutVersionTitle() {
  const gt = useGT();
  const messages = useMessages();
  // custom: T3's own version, which this build does not change (tkstang/two-versions)
  const version = useT3Version() ?? APP_VERSION;
  const { copyToClipboard } = useCopyToClipboard<void>({
    target: {
      target: "version",
      unavailableMessage: msg("Clipboard API is unavailable while copying version."),
      failureMessage: msg("Failed to copy version to the clipboard."),
    },
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not copy version`,
          description: thrownErrorMessage(error, messages),
        }),
      );
    },
  });

  return (
    <span className="flex flex-col gap-1">
      <span className="inline-flex items-baseline gap-2">
        {}
        <span>{"T3 Code"}</span>
        <code className="text-2xs font-medium">
          <SharedTooltipTrigger
            render={
              <InlineButton
                tone="muted"
                aria-label={gt`Copy version ${{ version }}`}
                onClick={() => copyToClipboard(version, undefined)}
              >
                {version}
              </InlineButton>
            }
            label={
              <>
                <T>Copy version</T>
              </>
            }
          />
        </code>
      </span>
      <TsCodeVersion />
    </span>
  );
}
