/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { FileTextIcon } from "lucide-react";
import { useState } from "react";

import { type ComposerThreadTarget, useComposerDraftStore } from "../composerDraftStore";
import { Button } from "../components/ui/button";
import { toastManager } from "../components/ui/toast";
import { randomUUID } from "../lib/utils";
import { capturePage, pageAttachmentName, pageAttachmentText } from "./pageCapture";

async function attachPage(target: ComposerThreadTarget): Promise<void> {
  const page = await capturePage();
  if (page === null) return;
  const file = new File([pageAttachmentText(page)], pageAttachmentName(page), {
    type: "text/plain",
  });
  const { addedIds } = useComposerDraftStore.getState().addFiles(
    target,
    [
      {
        type: "file",
        id: randomUUID(),
        name: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        file,
      },
    ],
    { allowDuplicates: true, appendReference: true },
  );
  if (addedIds.length === 0) throw new Error("This message has no room for another attachment.");
}

/** Puts the page, or the text selected on it, in the draft as a file. It never sends. */
export function AttachPageButton(props: { readonly target: ComposerThreadTarget }) {
  const [busy, setBusy] = useState(false);
  const attach = () => {
    setBusy(true);
    void attachPage(props.target)
      .catch((error: unknown) => {
        toastManager.add({
          type: "error",
          title: "Could not attach the page",
          description: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => setBusy(false));
  };
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      disabled={busy}
      aria-label="Attach this page"
      title="Attach this page, or the text selected on it"
      onClick={attach}
    >
      <FileTextIcon />
      Page
    </Button>
  );
}
