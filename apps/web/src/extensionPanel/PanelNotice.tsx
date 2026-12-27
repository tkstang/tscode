/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { SlidersHorizontalIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "../components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../components/ui/empty";
import { usePanelSettingsDialog } from "./panelSettingsDialog";

/** What the panel says when it has no chat to show, always with a way on. */
export function PanelNotice(props: {
  readonly title: string;
  readonly description: string;
  readonly children?: ReactNode;
}) {
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyTitle>{props.title}</EmptyTitle>
        <EmptyDescription>{props.description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex flex-wrap justify-center gap-2">
          {props.children}
          <Button
            size="sm"
            variant="outline"
            onClick={() => usePanelSettingsDialog.setState({ open: true })}
          >
            <SlidersHorizontalIcon />
            Panel settings
          </Button>
        </div>
      </EmptyContent>
    </Empty>
  );
}
