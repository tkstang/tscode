/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import { ArrowLeftIcon } from "lucide-react";
import { useState, type ComponentType, type ReactNode } from "react";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { matchThread, type Meta, type Index, type Details } from "./contract";
import { type Selection, type PanelProps, openMeta, useSelection } from "./navigation";
import { type Answer, useReader } from "./reader";
import { useAnswer, useThreadMeta } from "./useMetas";

export interface ContentProps extends PanelProps {
  meta: Meta;
  metas: Index;
  selection: Selection;
  detail: Details;
}

export function ReadState({ answer, children }: { answer: Answer<unknown>; children: ReactNode }) {
  if (answer.data === null && answer.failure === "away") return null;
  if (answer.data === null)
    return (
      <p role="status" className="p-3 text-sm text-muted-foreground">
        {answer.failure === "large"
          ? "Too large to display."
          : answer.failure === "missing"
            ? "Not found."
            : "Loading…"}
      </p>
    );

  return (
    <div className={answer.failure ? "flex min-h-0 flex-1 flex-col opacity-60" : "contents"}>
      {answer.failure && (
        <p role="status" className="p-2 text-xs">
          Metas is unavailable. Last read {answer.at && <RelativeTime timestamp={answer.at} />}
        </p>
      )}
      {children}
    </div>
  );
}

export function MetaPanel({
  Content,
  ...props
}: PanelProps & { Content: ComponentType<ContentProps> }) {
  const { index, match, reader } = useThreadMeta(props.threadRef, true, props.visible);
  const selected = useSelection(props.threadRef);
  // A restored tab starts without a selection. Closing its Meta can remove the thread link.
  const [restored, setRestored] = useState<{ generation: number; id: string } | null>(null);
  const remembered = restored?.generation === reader.generation ? restored.id : undefined;
  const id =
    selected?.id ??
    remembered ??
    match?.meta.id ??
    matchThread(index.data, props.threadRef, true)?.meta.id;
  if (!selected && !remembered && id) setRestored({ generation: reader.generation, id });
  const meta = id ? index.data?.get(id) : undefined;
  const selection = selected ?? { id: id ?? "", back: [] };
  const previous = selection.back.at(-1);
  if (reader.refused || !reader.hasToken)
    return (
      <p className="p-3 text-sm">
        {reader.refused
          ? "Metas refused the reader token. Replace it in Settings › Home."
          : "Set up Metas in Settings › Home."}
      </p>
    );
  return (
    <ReadState answer={index}>
      {previous && (
        <div className="p-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              openMeta(props.threadRef, { id: previous, back: selection.back.slice(0, -1) })
            }
          >
            <ArrowLeftIcon />
            Back
          </Button>
        </div>
      )}
      {meta && index.data ? (
        meta.closed ? (
          <p className="p-3">{meta.name} · Closed</p>
        ) : (
          <Snapshot
            key={meta.id}
            {...props}
            selection={selection}
            meta={meta}
            metas={index.data}
            Content={Content}
          />
        )
      ) : (
        <p className="p-3 text-sm">No linked Meta.</p>
      )}
    </ReadState>
  );
}

function Snapshot({
  Content,
  ...props
}: Omit<ContentProps, "detail"> & { Content: ComponentType<ContentProps> }) {
  const reader = useReader();
  const answer = useAnswer(reader.details(props.meta.id), props.visible, props.meta.revision);
  return (
    <ReadState answer={answer}>
      {answer.data &&
        (answer.data.meta.closed ? (
          <p className="p-3">Closed</p>
        ) : (
          <Content {...props} detail={answer.data} />
        ))}
    </ReadState>
  );
}
