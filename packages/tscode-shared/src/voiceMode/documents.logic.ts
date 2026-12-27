/* oxlint-disable t3code/no-untranslated-copy -- personal English-only customization */
// Custom (tkstang/voice): reading a whole message of a thread, or a file one names, a part at a
// time. A safety boundary: the model names an item it was given and never a path, so text it read
// can't send it to another file. See fork/features/voice.md.
import { resolveMarkdownLinkPath } from "@t3tools/shared/fileLinks";
import {
  extractInlineCodeSpans,
  extractMarkdownLinkHrefs,
  inlineCodeFilePathCandidate,
  parseMarkdownFileLink,
} from "@t3tools/shared/markdownLinks";
import { isNetworkPath, workspaceRelativeFilePath } from "@t3tools/shared/path";

import { field, FIELDS } from "./fields.logic.ts";
import type { HandleTable, ReadableItem } from "./handles.logic.ts";
import { isBlank } from "./proposals.logic.ts";
import {
  closingView,
  isToolError,
  itemOfHandle,
  lastReply,
  objectArgs,
} from "./readTools.logic.ts";
import type { RealtimeTool } from "./realtime.logic.ts";
import { maskSecrets } from "./redact.logic.ts";
import {
  machineConnected,
  type VoiceFile,
  type VoiceFileFailure,
  type VoiceMessage,
  type VoiceReads,
} from "./voiceReads.logic.ts";

export const READ_THREAD: RealtimeTool = {
  type: "function",
  name: "read_thread",
  description:
    "Reads a message of a thread in full, or a document (Markdown, text, HTML or CSV) a message links to or names. Without item: the thread's last message, or, when that only repeats what Thomas must do, the reply before it, with the repeat in closing. The result lists the message's files and the messages before it, each with an item: pass one to read it. Long text comes in parts: pass the same item and the next part to go on. It can't open web links, such as GitHub ones, or see images.",
  parameters: {
    type: "object",
    properties: {
      thread: { type: "string", description: "A handle: t1. Leave out when giving item." },
      item: {
        type: "string",
        description: "What to read, from an earlier result: m1 is a message, f1 a file.",
      },
      part: { type: "integer", minimum: 1, description: "1 unless going on in the same item." },
    },
    additionalProperties: false,
  },
};

export const READING_INSTRUCTIONS = [
  "You can read any recent message of a thread in full, and the documents a message links to or names, with read_thread. Do that before you say you can't see something. Thomas can't paste or type into this conversation, so never ask him to: what he pasted or linked in a thread is there for you to read. You can't open web links or see images and screenshots; the thread's own agent can.",
  "A status, a recap and older messages show how a message begins: cut, or begins, means there is more that you haven't seen. When what he asks about isn't in what you see, read the reply with read_thread, and never say that something isn't there until you have read every part. If it can't be read, say that you see only how it begins.",
  "When he wants to go through a document, read it, then take him through it one question or point at a time, in short spoken sentences, and wait for his answer. Read the next part when you reach it, not before.",
];
export const READING_THEN_ACTING =
  "As you go through a document, keep his answers in mind and send them to the thread when he asks. Once read_thread has given you text, you can't act until he speaks again, so do what he asked for before you read on.";

const HINTS = {
  "item-not-found":
    "Nothing was read. Use an item from an earlier result of this session, without thread. To start again, give only the thread.",
  "part-not-found": "The item has fewer parts than that: the last part read said how many.",
  "no-messages": "This thread has no messages yet.",
  "thread-unavailable":
    "The thread couldn't be read just now. Tell Thomas, and try again if he asks.",
  "machine-away": "The thread's machine isn't connected, so nothing there can be read now.",
  "file-refused":
    "Its name or folder says it may hold passwords or keys, so voice never opens it. Tell Thomas that.",
  "file-not-document":
    "Voice only opens documents, such as Markdown, text, HTML or CSV, not code or settings. The thread's own agent can read it.",
  "file-outside":
    "It is a link to a file outside the thread's folder, or on a network drive, so voice doesn't open it. Tell Thomas that.",
  "file-missing": "There is no file at that path on the thread's machine. Tell Thomas that.",
  "file-not-text":
    "It is a folder or not a text file, such as a PDF, so voice can't read it. The thread's own agent may.",
  "file-no-access": "This device isn't allowed to read files on that machine. Tell Thomas that.",
  "file-unreadable": "The file couldn't be read just now. Tell Thomas, and try again if he asks.",
} as const satisfies Record<VoiceFileFailure, string> & Record<string, string>;

const refused = (error: keyof typeof HINTS) => ({ error, hint: HINTS[error] });

const FILES_LISTED = 20;
const OLDER_LISTED = 5;

export async function readThread(
  input: unknown,
  reads: Pick<VoiceReads, "reachable" | "machines" | "read" | "files">,
  handles: HandleTable,
  options: {
    /** The thread read when neither `thread` nor `item` is given. */
    readonly focus?: string | undefined;
    /** A single-thread session's own thread. */
    readonly only?: string | undefined;
  } = {},
): Promise<object> {
  const args = objectArgs(input, ["thread", "item", "part"]);
  const part = isBlank(args?.part) ? 1 : args?.part;
  if (args === undefined || typeof part !== "number" || !Number.isInteger(part) || part < 1)
    return { error: "input-invalid" };
  const items = reads.reachable();
  let wanted: ReadableItem | undefined;
  if (!isBlank(args.item)) {
    wanted = typeof args.item === "string" ? handles.readable(args.item) : undefined;
    if (
      wanted === undefined ||
      (!isBlank(args.thread) && handles.itemKey(String(args.thread)) !== wanted.itemKey)
    )
      return refused("item-not-found");
  } else if (part > 1) return refused("item-not-found");
  const thread = itemOfHandle(
    wanted === undefined
      ? isBlank(args.thread)
        ? options.focus
        : args.thread
      : handles.handle(wanted.itemKey),
    items,
    handles,
  );
  if (isToolError(thread)) return thread;
  if (options.only !== undefined && thread.key !== options.only) return { error: "other-thread" };
  const messageHandle = (message: VoiceMessage) =>
    handles.readableHandle({ kind: "message", itemKey: thread.key, messageId: message.id });
  const about = {
    thread: { handle: handles.handle(thread.key), title: field("title", thread.title) },
  };

  // Later parts come from the text the first was cut from, which may have changed since.
  if (wanted?.parts !== undefined && part > 1) return partResult(about, wanted, part, handles);
  if (!machineConnected(reads.machines(), thread.environmentId)) return refused("machine-away");

  if (wanted?.kind === "file") {
    const read = await readFile(wanted.file, thread, reads);
    if ("error" in read) return refused(read.error);
    wanted.parts = splitParts(maskSecrets(read.text));
    wanted.cutOff = read.truncated;
    return partResult(about, wanted, part, handles);
  }

  const state = await reads
    .read(thread.environmentId, thread.threadId)
    .catch(() => "thread-unavailable" as const);
  if (typeof state === "string") return refused(state);
  const { messages } = state;
  const wantedId = wanted?.messageId;
  const { at, closing } =
    wantedId === undefined
      ? lastReply(messages)
      : { at: messages.findIndex((message) => message.id === wantedId), closing: undefined };
  const message = messages[at];
  if (message === undefined)
    return refused(wantedId === undefined ? "no-messages" : "item-not-found");
  const item = wanted ?? handles.readable(messageHandle(message))!;
  item.parts = splitParts(maskSecrets(message.text));
  const result = partResult(about, item, part, handles);
  if ("error" in result || part > 1) return result;

  const files = filesOf(message);
  const images = message.attachments?.filter((attachment) => attachment.type === "image").length;
  return {
    ...result,
    role: message.role,
    at: message.at,
    ...(closing === undefined ? {} : { closing: closingView(thread.key, closing, handles) }),
    ...(files.length === 0
      ? {}
      : {
          files: files.slice(0, FILES_LISTED).map((file) => ({
            item: handles.readableHandle({ kind: "file", itemKey: thread.key, file }),
            name: field("fileName", "path" in file ? file.path : file.name),
          })),
        }),
    ...(files.length > FILES_LISTED ? { moreFiles: files.length - FILES_LISTED } : {}),
    ...(images ? { imagesYouCannotSee: images } : {}),
    ...(at === 0
      ? { older: "None in reach. T3 gives voice only a thread's recent messages." }
      : {
          older: messages
            .slice(Math.max(0, at - OLDER_LISTED), at)
            .reverse()
            .map((older) => ({
              item: messageHandle(older),
              role: older.role,
              at: older.at,
              begins: field("messageStart", older.text),
            })),
        }),
  };
}

function partResult(about: object, item: ReadableItem, part: number, handles: HandleTable) {
  const parts = item.parts ?? [];
  const text = parts[part - 1];
  if (text === undefined) return refused("part-not-found");
  return {
    ...about,
    item: handles.readableHandle(item),
    part,
    parts: parts.length,
    text,
    ...(item.kind === "file" && item.cutOff === true
      ? { cutOff: "Only the start of this file could be read; it is very long." }
      : {}),
  };
}

/**
 * Whole text in parts, ending at a paragraph, line or word when one is near the end. Mask first: a
 * secret cut in two would no longer look like one.
 */
export function splitParts(text: string): string[] {
  const { limit } = FIELDS.documentPart;
  const parts: string[] = [];
  let at = 0;
  while (text.length - at > limit) {
    const slice = text.slice(at, at + limit);
    const end =
      ["\n\n", "\n", " "]
        .map((stop) => slice.lastIndexOf(stop) + stop.length)
        .find((stop) => stop > limit * 0.75) ??
      // Never between the halves of a character.
      (/[\uD800-\uDBFF]$/u.test(slice) ? limit - 1 : limit);
    parts.push(slice.slice(0, end));
    at += end;
  }
  return [...parts, text.slice(at)];
}

/** A Markdown link. Bounded, so that a long run of brackets isn't scanned again from each one. */
const LINK = /\[[^[\]]{0,500}\]\((?:<[^>]{0,2000}>)?[^)]{0,2000}\)/gu;

/** The files a message carries, links to or names by path, in that order. */
export function filesOf(message: VoiceMessage): VoiceFile[] {
  const attached = (message.attachments ?? []).filter((attachment) => attachment.type === "file");
  const paths = new Set<string>();
  const add = (href: string | null) => {
    const path = href === null ? undefined : parseMarkdownFileLink(href)?.path;
    if (path !== undefined && !/[\\/]$/u.test(path)) paths.add(path);
  };
  for (const href of extractMarkdownLinkHrefs(message.text)) add(href);
  for (const span of extractInlineCodeSpans(message.text)) add(inlineCodeFilePathCandidate(span));
  // Links were read above, and a path in one can hold spaces.
  for (const word of message.text.replace(LINK, " ").split(/\s+/u)) {
    const bare = word.replace(/^[@("'“‘<[*]+|[)"'”’>\],.;:!?*]+$/gu, "");
    // A folder may begin with one; only a pair is emphasis.
    let pairs = 0;
    while (pairs * 2 < bare.length && bare[pairs] === "_" && bare.at(-1 - pairs) === "_")
      pairs += 1;
    add(inlineCodeFilePathCandidate(bare.slice(pairs, bare.length - pairs)));
  }
  return [...attached, ...[...paths].map((path) => ({ path }))];
}

async function readFile(
  file: VoiceFile,
  thread: { readonly environmentId: string; readonly threadId: string },
  reads: Pick<VoiceReads, "files">,
) {
  const unreadable = () => ({ error: "file-unreadable" as const });
  if (!("path" in file)) {
    const allowed = mayOpen(file.name);
    if (allowed !== "yes") return { error: allowed };
    return reads.files.attachment(thread.environmentId, file).catch(unreadable);
  }
  const folder = reads.files.folder(thread.environmentId, thread.threadId);
  if (folder === undefined) return unreadable();
  const path = resolveMarkdownLinkPath(file.path, folder);
  const allowed = mayOpen(path);
  if (allowed !== "yes") return { error: allowed };
  if (isNetworkPath(path)) return { error: "file-outside" as const };
  // Written relative, T3 says when a link takes it out of the folder.
  const target = workspaceRelativeFilePath(path, folder) ?? path;
  return reads.files.read(thread.environmentId, folder, target).catch(unreadable);
}

/** Only documents: code, settings and dotfiles are where secrets live, under too many names to list. */
const DOCUMENT = /\.(?:md|mdx|markdown|txt|text|rst|adoc|org|html?|csv|tsv)$/u;
const CREDENTIAL_FOLDER =
  /^(?:\.(?:ssh|gnupg|aws|azure|kube|docker|password-store|secrets?|credentials?|1password|op)|secrets?|credentials?|keychains|gcloud)$/u;
const CREDENTIAL_NAME = new RegExp(
  [
    String.raw`\.env(?:\.|$)`,
    String.raw`secret|credential|passwo?r?d|vault[-_ ]?pass`,
    String.raw`^id_(?:rsa|dsa|ecdsa|ed25519)`,
    String.raw`(?:^|[^a-z])(?:api|private|access|signing|deploy)[-_. ]?keys?(?:[^a-z]|$)`,
    String.raw`(?:^|[-_. ])(?:tokens?|keys?|creds?|cookies?)\.[a-z]+$`,
    String.raw`(?:recovery|backup)[-_ ]?codes?|seed[-_ ]?phrase`,
    String.raw`(?:^|[^a-z])service[-_ ]?account(?:[^a-z]|$)`,
    String.raw`\.(?:pem|key|p8|p12|pfx|ppk|jks|keystore|kdbx?|gpg|ovpn)(?:\.|$)`,
    String.raw`(?:bitwarden|lastpass|1password).*\.csv$`,
  ].join("|"),
  "u",
);

/** Whether voice may open a path: a document whose name and folders don't suggest credentials. */
export function mayOpen(path: string): "yes" | "file-not-document" | "file-refused" {
  // As a Mac or Windows would match it: any case, any spelling of a letter, no trailing dots.
  const plain = path.normalize("NFKC").toUpperCase().toLowerCase().replaceAll("\\", "/");
  const segments = plain.split("/").map((segment) => segment.replace(/[. ]+$/u, ""));
  const name = segments.at(-1) ?? "";
  if (
    segments.slice(0, -1).some((segment) => CREDENTIAL_FOLDER.test(segment)) ||
    CREDENTIAL_NAME.test(name)
  )
    return "file-refused";
  return DOCUMENT.test(name) && !name.startsWith(".") ? "yes" : "file-not-document";
}
