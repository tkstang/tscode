// Custom (tkstang/overview-send): sends from Overview with the composer's own command, as voice
// does, and remembers what was sent. See fork/features/overview-send.md.
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type AtomCommandResult,
  isAtomCommandOutcomeUnknown,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { CommandId, MessageId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

import { configuredHostedAppUrl } from "../../hostedPairing";
import { newMessageId } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readThreadShell } from "../../state/entities";
import { startComposerTurn } from "../../state/threads";
import { sendModes, threadRefFromCopy } from "./overviewSend.logic";

export type SendOutcome = "sent" | "failed" | "unknown";

/** `text` as the user's message to the thread, queued behind any running turn. */
export function messageTurn(ref: ScopedThreadRef, text: string) {
  return {
    environmentId: ref.environmentId,
    input: {
      threadId: ref.threadId,
      message: {
        messageId: newMessageId(),
        role: "user" as const,
        text,
        attachments: [],
      },
      ...sendModes(readThreadShell(ref)),
      dispatchMode: "queue" as const,
    },
  };
}

export function sendOutcome(result: AtomCommandResult<unknown, unknown>): SendOutcome {
  if (result._tag === "Success") return "sent";
  if (isAtomCommandOutcomeUnknown(result)) return "unknown";
  const error = squashAtomCommandFailure(result);
  const message = error instanceof Error ? error.message : String(error);
  return /did not confirm the message/iu.test(message) ? "unknown" : "failed";
}

const MAX_REFUSALS = 20;
/** By message ID, the first attempt that T3 isn't known to have refused. */
const nextAttempts = new Map<string, number>();

/**
 * Sends a turn. T3 takes a message with the same `id` once, however often and from wherever it is
 * sent. It keeps a refusal under its ID too, so a repeat after one goes on to the next.
 */
export async function sendTurn(
  turn: Parameters<typeof startComposerTurn.run>[1],
  id?: string,
): Promise<SendOutcome> {
  if (id === undefined)
    return sendOutcome(await runAtomCommand(appAtomRegistry, startComposerTurn, turn));
  const first = nextAttempts.get(id) ?? 0;
  for (let attempt = first; attempt < first + MAX_REFUSALS; attempt += 1) {
    const own = `${id}:${attempt}`;
    const { input } = turn;
    const result = await runAtomCommand(appAtomRegistry, startComposerTurn, {
      ...turn,
      input: {
        ...input,
        commandId: CommandId.make(own),
        message: { ...input.message, messageId: MessageId.make(own) },
      },
    });
    if (result._tag === "Success") return "sent";
    const error = squashAtomCommandFailure(result);
    // The server's words for a refusal it kept. A first refusal has its own reason.
    if (!(error instanceof Error && error.message.includes("was previously rejected")))
      return sendOutcome(result);
    nextAttempts.set(id, attempt + 1);
  }
  return "failed";
}

/** Queues `text` on the thread as the user, behind any running turn. */
export async function sendToThread(
  ref: ScopedThreadRef,
  text: string,
  id?: string,
): Promise<SendOutcome> {
  return sendTurn(messageTurn(ref, text), id);
}

/** The bold text an item starts with, or "" when it starts with anything else. */
export function leadOf(item: HTMLLIElement): string {
  const own = ownText(item);
  const strong = item.querySelector(":scope > strong, :scope > p > strong");
  const lead = strong?.textContent?.trim() ?? "";
  return lead !== "" && own.startsWith(lead) ? lead : "";
}

/** An item's own line: its text without the lists nested in it. */
export function ownText(item: HTMLLIElement): string {
  let text = "";
  for (const node of item.childNodes) {
    if (node instanceof HTMLElement && (node.tagName === "UL" || node.tagName === "OL")) continue;
    text += node.textContent ?? "";
  }
  return text.replace(/\s+/g, " ").trim();
}

/** The enclosing list items of `item` inside `root`, nearest first. */
export function ancestorItems(item: HTMLLIElement, root: HTMLElement): HTMLLIElement[] {
  const items: HTMLLIElement[] = [];
  let node = item.parentElement?.closest("li");
  while (node && root.contains(node)) {
    items.push(node);
    node = node.parentElement?.closest("li");
  }
  return items;
}

/** The thread whose chip sits on the nearest enclosing item's own line. */
export function threadRefNear(node: Node, root: HTMLElement) {
  let requireChoice = false;
  let item = (node instanceof Element ? node : node.parentElement)?.closest("li") ?? null;
  while (item && root.contains(item)) {
    for (const chip of item.querySelectorAll<HTMLElement>(
      "[data-unresolved-thread], [data-markdown-copy]",
    )) {
      if (chip.closest("li") !== item) continue;
      // The first link owns the item. A later one, here or on an enclosing item, is only a guess.
      if (chip.hasAttribute("data-unresolved-thread")) {
        requireChoice = true;
        continue;
      }
      const ref = threadRefFromCopy(chip.dataset.markdownCopy ?? "", configuredHostedAppUrl());
      if (ref) return { ref: scopeThreadRef(ref.environmentId, ref.threadId), requireChoice };
    }
    item = item.parentElement?.closest("li") ?? null;
  }
  return { ref: null, requireChoice };
}

/** Where `item` sits among the report's list items, to tell same-named choices apart. */
export function itemPath(item: HTMLLIElement, root: HTMLElement): string {
  return String([...root.querySelectorAll("li")].indexOf(item));
}

export interface OverviewSent {
  readonly at: string;
  readonly to: string;
}

const SENT_KEY = "t3code:custom:overview-sent:v1";
const MAX_SENT = 200;

function readSent(): Record<string, OverviewSent> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SENT_KEY) ?? "{}");
    return value && typeof value === "object" ? (value as Record<string, OverviewSent>) : {};
  } catch {
    return {};
  }
}

export const useOverviewSent = create<{ readonly sent: Record<string, OverviewSent> }>(() => ({
  sent: readSent(),
}));

/** Remembers a send on this device, keeping the newest `MAX_SENT`. */
export function markOverviewSent(key: string, value: OverviewSent): void {
  const entries = Object.entries({ ...useOverviewSent.getState().sent, [key]: value })
    .toSorted(([, a], [, b]) => a.at.localeCompare(b.at))
    .slice(-MAX_SENT);
  const sent = Object.fromEntries(entries);
  useOverviewSent.setState({ sent });
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify(sent));
  } catch {
    // Full or blocked storage: the mark still shows until reload.
  }
}
