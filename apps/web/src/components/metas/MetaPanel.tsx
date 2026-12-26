/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import { ArrowLeftIcon, DiamondIcon } from "lucide-react";
import { createContext, use, useRef, useState, type ComponentType, type ReactNode } from "react";
import { isEditableFocused } from "~/lib/editableFocus";
import { FileSurfaceNotice } from "../files/fileSurfaceChrome";
import { RelativeTime } from "../RelativeTime";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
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
  back: (() => void) | undefined;
  headingRef: (node: HTMLHeadingElement | null) => void;
}

export function BackButton({ back }: Pick<ContentProps, "back">) {
  if (!back) return null;
  return (
    <SharedTooltipTrigger
      label="Back"
      render={<Button size="icon-xs" variant="ghost" aria-label="Back" onClick={back} />}
    >
      <ArrowLeftIcon />
    </SharedTooltipTrigger>
  );
}

function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div
      role="status"
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
    >
      <DiamondIcon aria-hidden className="size-6 text-muted-foreground/60" />
      <p className="text-sm font-medium">{title}</p>
      {children}
    </div>
  );
}

export function ClosedStatus({ closed }: Pick<Meta, "closed">) {
  if (!closed) return null;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <Badge size="sm" variant="outline">
        Closed
      </Badge>
      <span className="truncate">
        {closed.outcome && closed.outcome + " · "}
        <time dateTime={closed.at}>
          {new Date(closed.at).toLocaleDateString(undefined, { dateStyle: "medium" })}
        </time>
      </span>
    </span>
  );
}

// An outer read already said that Metas is away; the reads inside it stay quiet.
const Announced = createContext(false);
const AnnouncedIncomplete = createContext(false);

const isIncomplete = (data: unknown) =>
  typeof data === "object" && data !== null && "incomplete" in data && data.incomplete === true;

function Incomplete({ data, children }: { data: unknown; children: ReactNode }) {
  const announced = use(AnnouncedIncomplete);
  if (announced || !isIncomplete(data)) return children;
  return (
    <AnnouncedIncomplete value={true}>
      <FileSurfaceNotice>
        Part of this answer couldn't be read, so something may be missing here.
      </FileSurfaceNotice>
      {children}
    </AnnouncedIncomplete>
  );
}

export function ReadState({
  answer,
  retry,
  compact = false,
  children,
}: {
  answer: Answer<unknown>;
  retry: () => void;
  compact?: boolean;
  children: ReactNode;
}) {
  const announced = use(Announced);
  if (answer.data === null) {
    const away = answer.failure === "away";
    const text = away
      ? "Metas isn't answering."
      : answer.failure === "large"
        ? "Too large to display."
        : answer.failure === "missing"
          ? "Not found."
          : "Loading…";
    return (
      <div
        role="status"
        className={
          compact
            ? "flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground"
            : "flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground"
        }
      >
        {!answer.failure && <Spinner size="sm" />}
        <p>{text}</p>
        {away && (
          <Button size="xs" variant="outline" onClick={retry}>
            Retry
          </Button>
        )}
      </div>
    );
  }
  const content = <Incomplete data={answer.data}>{children}</Incomplete>;
  if (!answer.failure || announced) return content;
  return (
    <Announced value={true}>
      <FileSurfaceNotice>
        Metas is unavailable. Last read {answer.at && <RelativeTime timestamp={answer.at} />}
      </FileSurfaceNotice>
      <div className="flex min-h-0 flex-1 flex-col opacity-60">{content}</div>
    </Announced>
  );
}

export function MetaPanel(props: PanelProps & { Content: ComponentType<ContentProps> }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <Panel {...props} />
    </div>
  );
}

function Panel({ Content, ...props }: PanelProps & { Content: ComponentType<ContentProps> }) {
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
  const lastHeading = useRef<string | null>(null);
  const headingRef = (node: HTMLHeadingElement | null) => {
    if (!node || !props.visible || lastHeading.current === selection.id) return;
    // Details can arrive after the user has moved on to typing.
    const active = node.ownerDocument.activeElement;
    // An embedded page hides whether it is being typed in.
    const typing = isEditableFocused(active) || !!active?.matches("iframe, webview");
    if (!typing && (previous || lastHeading.current)) node.focus({ preventScroll: true });
    lastHeading.current = selection.id;
  };
  const back = previous
    ? () => {
        lastHeading.current = selection.id;
        selectMeta(props.threadRef, { id: previous, back: selection.back.slice(0, -1) });
      }
    : undefined;
  if (reader.refused || !reader.hasToken)
    return (
      <Message title={reader.refused ? "Metas refused the reader token" : "Metas isn't set up"}>
        <p className="text-xs text-muted-foreground">
          {reader.refused ? "Replace it in Settings › Metas." : "Set it up in Settings › Metas."}
        </p>
      </Message>
    );
  return (
    <ReadState answer={index} retry={() => void reader.index.load(undefined, true)}>
      {meta && index.data ? (
        <Snapshot
          key={reader.generation + ":" + meta.id}
          {...props}
          selection={selection}
          meta={meta}
          metas={index.data}
          back={back}
          headingRef={headingRef}
          Content={Content}
        />
      ) : (
        <>
          <BackBar back={back} />
          <Message title={index.data?.incomplete ? "No readable Meta" : "No linked Meta"} />
        </>
      )}
    </ReadState>
  );
}

// Content draws Back in its own header; this row stands in while there is no content.
function BackBar({ back }: Pick<ContentProps, "back">) {
  if (!back) return null;
  return (
    <div className="flex h-10 shrink-0 items-center border-b border-border/60 px-2">
      <BackButton back={back} />
    </div>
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
    <>
      {!answer.data && <BackBar back={props.back} />}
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
    </>
  );
}
