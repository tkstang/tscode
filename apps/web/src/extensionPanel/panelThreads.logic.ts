/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/side-panel): the rules for threads started from the side panel.
import type { StartThreadTurnInput } from "@t3tools/client-runtime/operations";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS,
  type ReviewCommentContextRecord,
} from "@t3tools/contracts/composerContext";
import type { OrchestrationV2AppThread } from "@t3tools/contracts/orchestrationV2";
import {
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { SLASH_COMMAND_PATTERN } from "@t3tools/shared/model";

import type { PanelPlace } from "./panelSettings";

export interface PanelServer {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  readonly state: "connecting" | "connected" | "disconnected";
  /** Whether it takes threads without a project. */
  readonly noProject: boolean;
}

export type PanelDestination =
  | {
      readonly kind: "start";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId | null;
    }
  /** Goes on by itself once the server answers. */
  | { readonly kind: "connecting" | "disconnected"; readonly server: string }
  | { readonly kind: "choose-server" }
  | { readonly kind: "server-gone"; readonly server: string }
  | { readonly kind: "project-gone"; readonly server: string; readonly project: string }
  | { readonly kind: "no-project-off"; readonly server: string };

/**
 * Where a new thread starts. Only the chosen place, or without a choice the only server: a
 * missing place is reported, never replaced by another one.
 */
export function panelDestination(input: {
  readonly place: PanelPlace | null;
  readonly servers: ReadonlyArray<PanelServer>;
  /** The open projects of every server that has listed them. */
  readonly projects: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly id: ProjectId;
  }>;
}): PanelDestination {
  const { place, servers, projects } = input;
  if (place === null && servers.length > 1) return { kind: "choose-server" };
  const server =
    place === null
      ? servers[0]
      : servers.find((candidate) => candidate.environmentId === place.environmentId);
  if (server === undefined) {
    return place === null
      ? { kind: "choose-server" }
      : { kind: "server-gone", server: place.serverName };
  }
  if (server.state !== "connected") return { kind: server.state, server: server.name };
  const { environmentId } = server;
  const project = place?.project ?? null;
  if (project === null) {
    return server.noProject
      ? { kind: "start", environmentId, projectId: null }
      : { kind: "no-project-off", server: server.name };
  }
  return projects.some((open) => open.environmentId === environmentId && open.id === project.id)
    ? { kind: "start", environmentId, projectId: project.id }
    : { kind: "project-gone", server: server.name, project: project.name };
}

/**
 * The title with its prefix, or why there is none: "wait" until T3 has written its title, since a
 * rename before that stops it, and "leave" for a thread that was renamed or has the prefix.
 */
export function prefixedTitle(
  thread: Pick<OrchestrationV2AppThread, "title" | "titleRegeneration" | "titleRenamed">,
  prefix: string,
): { readonly title: string } | "wait" | "leave" {
  if (thread.titleRenamed === true) return "leave";
  // T3 writes `false` when its title is done, or when it gave up and kept the first words.
  if (thread.titleRegeneration != null || thread.titleRenamed === undefined) return "wait";
  return thread.title.startsWith(prefix) ? "leave" : { title: `${prefix} ${thread.title}` };
}

const INSTRUCTIONS_INTRO =
  "My instructions for every thread I start from the browser side panel. Follow them in this whole thread.";

export const PANEL_INSTRUCTIONS_MAX_CHARS =
  COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS - INSTRUCTIONS_INTRO.length - 2;

/**
 * The first message with the instructions attached. They travel as message context: the server
 * gives it to every provider in full, but writes the title from the message text alone. A review
 * comment is the kind that holds the user's own words and that every T3 client can show.
 */
export function withPanelInstructions(
  message: StartThreadTurnInput["message"],
  instructions: string,
): StartThreadTurnInput["message"] {
  // A command is read from the whole message, so anything added would break it or be its argument.
  const isCommand = SLASH_COMMAND_PATTERN.test(message.text.trimStart());
  if (instructions.trim() === "" || isCommand) return message;
  const record: ReviewCommentContextRecord = {
    version: 1,
    kind: "review-comment",
    contextId: toKindScopedComposerContextId("review-comment", "side-panel-instructions"),
    label: "Side panel instructions",
    sectionId: "side-panel",
    sectionTitle: "Sent with every new thread",
    filePath: "Side panel",
    startIndex: 0,
    endIndex: 0,
    rangeLabel: "instructions",
    text: `${INSTRUCTIONS_INTRO}\n\n${instructions.trim()}`.slice(
      0,
      COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS,
    ),
    diff: "",
  };
  return {
    ...message,
    // Last, because a leading "$" names a skill only at the very start.
    text: `${message.text}\n\n${formatComposerContextReference(record)}`,
    context: {
      ...message.context,
      version: 1,
      records: [...(message.context?.records ?? []), record],
    },
  };
}
