/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";
import { maskMarkdownFrontmatter } from "@t3tools/shared/markdownFrontmatter";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { observeIntersection } from "~/lib/observeIntersection";
import { createContext, use, useState, type ComponentProps } from "react";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { useOpenLink } from "~/browser/useOpenLink";
import { wordsHast } from "~/markdown/wordsHast";
import { RenderErrorBoundary } from "../RenderErrorBoundary";
import ChatMarkdown from "../ChatMarkdown";
import { MarkdownThreadLink } from "../chat/MarkdownThreadLink";
import { toastManager } from "../ui/toast";
import { metaPath } from "./contract";
import { openMeta, type PanelProps, type Selection } from "./navigation";
import { useReader } from "./reader";
import { useAnswer } from "./useMetas";

interface DocumentLocation extends PanelProps {
  selection: Selection;
  commit: string;
  source?: string;
}
const Location = createContext<DocumentLocation | null>(null);
const InsideLink = createContext(false);
const inert = { inert: true };

function showFile({ threadRef, selection, commit }: DocumentLocation, path: string) {
  openMeta(threadRef, { ...selection, file: { commit, path } }, "meta-files");
}

export function LocalImage({ body, alt }: { body: Blob; alt: string }) {
  return (
    <img
      alt={alt}
      className="max-w-full"
      ref={(node) => {
        if (!node) return;
        const url = URL.createObjectURL(body);
        node.src = url;
        return () => URL.revokeObjectURL(url);
      }}
    />
  );
}

function EmbeddedImage({ path, alt }: { path: string; alt: string }) {
  const location = use(Location)!;
  const nested = use(InsideLink);
  const reader = useReader();
  const [nearby, setNearby] = useState(() => typeof IntersectionObserver === "undefined");
  const { data } = useAnswer(
    reader.file(location.selection.id, location.commit, path),
    location.visible && nearby,
  );
  if (!(data instanceof Blob))
    return (
      <span
        ref={
          nearby
            ? undefined
            : (node) => {
                if (!node) return;
                return observeIntersection(
                  node,
                  (entry) => {
                    if (entry.isIntersecting) setNearby(true);
                  },
                  { rootMargin: "160px" },
                );
              }
        }
      >
        {alt || path}
      </span>
    );
  const image = <LocalImage body={data} alt={alt} />;
  return nested ? (
    image
  ) : (
    <button type="button" aria-label={"Open " + path} onClick={() => showFile(location, path)}>
      {image}
    </button>
  );
}

function Image({ src, alt }: ComponentProps<"img">) {
  const location = use(Location)!;
  const path = typeof src === "string" ? metaPath(src, location.source) : null;
  return path && /\.(?:png|jpe?g|webp|gif)$/i.test(path) ? (
    <EmbeddedImage key={path} path={path} alt={alt ?? ""} />
  ) : (
    <span>{alt}</span>
  );
}

function Anchor({ href, children }: ComponentProps<"a">) {
  const location = use(Location)!;
  const open = useOpenLink(location.threadRef);
  if (!href) return children;
  if (href.startsWith("t3-thread://")) {
    const link = parseThreadLinkHref(href);
    return link ? (
      <MarkdownThreadLink
        environmentId={location.threadRef.environmentId}
        threadRef={location.threadRef}
        link={link}
        label={typeof children === "string" ? children : null}
      />
    ) : (
      children
    );
  }
  const body = <InsideLink value={true}>{children}</InsideLink>;
  if (/^https?:\/\//i.test(href) && URL.canParse(href))
    return (
      <a
        href={href}
        rel="noreferrer"
        target="_blank"
        onClick={(event) => {
          event.preventDefault();
          void open(href, { event }).catch(() =>
            toastManager.add({ type: "error", title: "Unable to open link" }),
          );
        }}
      >
        {body}
      </a>
    );
  const path = metaPath(href, location.source);
  return path ? (
    <button
      type="button"
      className="cursor-pointer text-left text-primary underline"
      onClick={() => showFile(location, path)}
    >
      {body}
    </button>
  ) : (
    children
  );
}

type MarkdownProps = DocumentLocation & { text: string };

export function MetaMarkdown(props: MarkdownProps) {
  return (
    <RenderErrorBoundary
      resetKeys={[props.text]}
      fallback={<pre className="whitespace-pre-wrap [overflow-wrap:anywhere]">{props.text}</pre>}
    >
      <MarkdownBody {...props} />
    </RenderErrorBoundary>
  );
}

// React's commit overflows the stack outside the boundary on very deep trees, so refuse them first.
const MAX_DEPTH = 200;
function assertShallow(root: ReturnType<typeof wordsHast>) {
  let level: ReadonlyArray<object> = [root];
  for (let depth = 0; level.length > 0; depth++) {
    if (depth > MAX_DEPTH) throw new Error("Markdown is nested too deeply.");
    level = level.flatMap((node) =>
      "children" in node && Array.isArray(node.children) ? node.children : [],
    );
  }
}

// ChatMarkdown's regular media handlers can contact remote hosts. Replace them at the
// sanitized tree boundary, before React creates an image or a workspace link.
function MarkdownBody({ text, ...location }: MarkdownProps) {
  const source = maskMarkdownFrontmatter(text);
  const tree = wordsHast(source, {
    math: false,
    breaks: false,
    escapeHtml: true,
    localFileLinks: false,
    insights: false,
    extensions: {},
  });
  assertShallow(tree);
  if (!/[<[:@]|www\./i.test(source))
    return (
      <ChatMarkdown
        text={source}
        cwd={undefined}
        sourceControlContent
        extensions={inert}
        parseRawHtml={false}
      />
    );
  return (
    <Location value={location}>
      <div className="chat-markdown w-full min-w-0 [overflow-wrap:anywhere]">
        {toJsxRuntime(tree, { Fragment, jsx, jsxs, components: { a: Anchor, img: Image } })}
      </div>
    </Location>
  );
}
