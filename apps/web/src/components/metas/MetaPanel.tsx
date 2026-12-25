/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import { ArrowLeftIcon } from "lucide-react";
import { useState, type ComponentType, type ReactNode } from "react";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { matchThread, type Meta, type Index, type Details } from "./contract";
import { type Selection, type PanelProps, selectMeta, useSelection } from "./navigation";
import { type Answer, useReader } from "./reader";
import { useAnswer, useThreadMeta } from "./useMetas";

export interface ContentProps extends PanelProps {
  meta: Meta;
  metas: Index;
  selection: Selection;
  detail: Details;
  refreshDetail: () => Promise<string | undefined>;
}

export function ClosedStatus({ closed }: Pick<Meta, "closed">) {
  if (!closed) return null;
  return (
    <span className="text-xs text-muted-foreground">
      Closed{closed.outcome && " · " + closed.outcome} ·{" "}
      <time dateTime={closed.at}>
        {new Date(closed.at).toLocaleDateString(undefined, { dateStyle: "medium" })}
      </time>
    </span>
  );
}

export function ReadState({
  answer,
  retry,
  children,
}: {
  answer: Answer<unknown>;
  retry: () => void;
  children: ReactNode;
}) {
  if (answer.data === null && answer.failure === "away")
    return (
      <div role="status" className="p-3 text-sm text-muted-foreground">
        {"Metas isn't answering. "}
        <Button size="sm" variant="ghost" onClick={retry}>
          Retry
        </Button>
      </div>
    );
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
    <ReadState answer={index} retry={() => void reader.index.load(undefined, true)}>
      {previous && (
        <div className="p-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              selectMeta(props.threadRef, { id: previous, back: selection.back.slice(0, -1) })
            }
          >
            <ArrowLeftIcon />
            Back
          </Button>
        </div>
      )}
      {meta && index.data ? (
        <Snapshot
          key={meta.id}
          {...props}
          selection={selection}
          meta={meta}
          metas={index.data}
          Content={Content}
        />
      ) : (
        <p className="p-3 text-sm">No linked Meta.</p>
      )}
    </ReadState>
  );
}

function Snapshot({
  Content,
  ...props
}: Omit<ContentProps, "detail" | "refreshDetail"> & { Content: ComponentType<ContentProps> }) {
  const reader = useReader();
  const details = reader.details(props.meta.id);
  const answer = useAnswer(details, props.visible, props.meta.revision);
  const refreshDetail = async () => {
    void reader.index.load(undefined, true);
    await details.load(props.meta.revision, true);
    return details.store.getState().data?.workspaceCommit;
  };
  return (
    <ReadState answer={answer} retry={refreshDetail}>
      {answer.data && (
        <Content
          {...props}
          meta={answer.data.meta.revision >= props.meta.revision ? answer.data.meta : props.meta}
          detail={answer.data}
          refreshDetail={refreshDetail}
        />
      )}
    </ReadState>
  );
}
