// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-date -- Standalone Node service uses native crypto, stderr and millisecond timestamps.
import * as NodeCrypto from "node:crypto";
import { z } from "zod";
import {
  MAX_GROUP_LINKS,
  canPutInside,
  withGroupLink,
  type GroupLinksDocument,
} from "../../packages/tscode-shared/src/mobileSpaces/groupLinks.ts";
import {
  MAX_SUPERPINS,
  placeSuperpin,
  type SuperpinsDocument,
} from "../../packages/tscode-shared/src/mobileSpaces/superpins.ts";
import {
  MAX_THREAD_NESTS,
  emptyNests,
  fitThreadNests,
  nestChoices,
  withThreadNest,
  type ThreadNestsDocument,
} from "../../packages/tscode-shared/src/mobileSpaces/threadNests.ts";
import type { VersionedDocument } from "./server.ts";

const sender = "dd8192fc-9684-4f58-89e6-f8bbfc5a9f92";
export const kept = 64;
const threadKey = z
  .string()
  .max(512)
  .regex(/^[^:\s/]+:(?!\/\/)\S+$/)
  .refine((key) => !/[\p{Cc}]/u.test(key))
  .describe("environmentId:threadId (split at the first colon)");
const groupId = z
  .string()
  .min(1)
  .max(256)
  .regex(/^\S+$/)
  .refine((id) => !Object.hasOwn(Object.prototype, id) && !/[\p{Cc}]/u.test(id));
const requestKey = z
  .string()
  .regex(/^[\w.-]{1,96}$/)
  .describe("Fresh per change. Retry identical arguments with this key.");
const callerLabel = z
  .string()
  .regex(/^[\w.@-]{1,48}$/)
  .optional();
const pin = z
  .strictObject({ previousThreadKey: threadKey.nullable(), beforeThreadKey: threadKey.nullable() })
  .nullable();
const choice = z.union([threadKey, z.enum(["detached", "cleared"])]);
const change = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("superpin"), threadKey, before: pin, after: pin }),
  z.strictObject({ kind: z.literal("nest"), threadKey, before: choice, after: choice }),
  z.strictObject({
    kind: z.literal("group"),
    groupId,
    before: groupId.nullable(),
    after: groupId.nullable(),
  }),
]);
type Change = z.infer<typeof change>;

const record = z.strictObject({
  key: z.string(),
  intent: z.string(),
  stamp: z.number().optional(),
  receipt: z.strictObject({
    ok: z.literal(true),
    changeId: z.uuid(),
    caller: callerLabel,
    undoOf: z.uuid().optional(),
    change,
    changed: z.boolean(),
    retry: z.string(),
    unchecked: z.array(z.strictObject({ fact: z.string(), meaning: z.string() })),
  }),
});
export type AgentRecord = z.infer<typeof record>;
export type AgentDocuments = Record<"superpins" | "nests" | "groups", VersionedDocument>;

const errors = {
  UNKNOWN_TOOL: "Choose a tool from tools/list.",
  INVALID_ARGUMENT:
    "Check tools/list for required fields, allowed values and unexpected arguments.",
  INVALID_THREAD_KEY:
    "Use environmentId:threadId with both IDs, no spaces or thread links. Keep colons in the thread ID.",
  INVALID_CALLER: "Use a short caller label of 1–48 letters, digits or _ . @ -.",
  REQUEST_CONFLICT:
    "This request key already identifies another operation. Check the original call before making a new change.",
  UNKNOWN_CHANGE: "No retained receipt for that change. Read the arrangement before proceeding.",
  UNDO_CONFLICT:
    "The affected choice or position has changed. Read the arrangement before making a new choice.",
  NO_CHANGE: "The original request changed nothing.",
  INVALID_ANCHOR: "Choose a different, existing superpin as beforeThreadKey.",
  INVALID_NEST:
    "Choose a different top-level parent and a child without manual children. Manual nests allow one level and no cycles.",
  INVALID_GROUP:
    "Choose a different outer group at the top level. A group holding groups cannot go inside another.",
  LIMIT:
    "The change would exceed the document limit or cannot be represented. Check the arrangement and available room.",
  UNAVAILABLE:
    "Cannot safely read or save the arrangement. Check service storage and retry with the same key.",
} as const;
type Code = keyof typeof errors;
function failure(code: Code) {
  return { ok: false as const, code, message: errors[code] };
}

function tool<N extends string, S extends z.ZodObject>(
  name: N,
  title: string,
  description: string,
  schema: S,
) {
  const readOnlyHint = name === "read_arrangement";
  const { properties, required } = z.toJSONSchema(schema, { io: "input" });
  return {
    definition: {
      name,
      title,
      description,
      inputSchema: {
        type: "object" as const,
        properties: z.record(z.string(), z.json()).parse(properties),
        ...(required ? { required } : {}),
        additionalProperties: false,
      },
      annotations: {
        readOnlyHint,
        destructiveHint: !readOnlyHint,
        idempotentHint: readOnlyHint,
        openWorldHint: false,
      },
    },
    parse(args: unknown) {
      const parsed = schema.safeParse(args);
      if (!parsed.success) {
        const badKey = parsed.error.issues.some((issue) =>
          ["threadKey", "parentThreadKey", "beforeThreadKey"].includes(String(issue.path[0])),
        );
        return failure(badKey ? "INVALID_THREAD_KEY" : "INVALID_ARGUMENT");
      }
      return { ok: true as const, name, args: parsed.data };
    },
  };
}
const tools = [
  tool(
    "read_arrangement",
    "Read the shared arrangement",
    "Only when the user asks. List saved superpins in order, manual nests and group links. Verify live facts in T3. Filter by thread or group (either end). Pass nextOffset as offset to continue.",
    z.strictObject({
      threadKey: threadKey.optional(),
      groupId: groupId.optional(),
      offset: z
        .number()
        .int()
        .min(0)
        .max(MAX_GROUP_LINKS + MAX_THREAD_NESTS + MAX_SUPERPINS)
        .optional(),
    }),
  ),
  tool(
    "set_superpin",
    "Change a shared superpin",
    "Only when the user asks. Add or move a fixed row before another superpin, or remove it. Without a target, append new pins and keep existing positions. T3 regular pins stay on the server.",
    z.strictObject({
      threadKey,
      action: z.enum(["pin", "remove"]),
      beforeThreadKey: threadKey.optional(),
      requestKey,
    }),
  ),
  tool(
    "set_thread_nest",
    "Change a manual thread nest",
    "Only when the user asks. Nest the usual row under parentThreadKey, detach it, or use the recorded starter (default). Check both threads in T3 first. This changes no group, pin or crew.",
    z.strictObject({
      threadKey,
      action: z.enum(["nest", "detach", "default"]),
      parentThreadKey: threadKey.optional(),
      requestKey,
    }),
  ),
  tool(
    "set_group_nest",
    "Change a group link",
    "Only when the user asks. Put an existing thread group inside outerGroupId or take it out. Verify both groups in T3 first. Membership and order stay unchanged.",
    z.strictObject({
      groupId,
      action: z.enum(["nest", "remove"]),
      outerGroupId: groupId.optional(),
      requestKey,
    }),
  ),
  tool(
    "undo_change",
    "Undo a shared arrangement change",
    "Only when the user asks. Reverse one retained change by receipt ID if its result still matches. Use a fresh request key for the undo.",
    z.strictObject({
      changeId: z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
      requestKey,
    }),
  ),
];
export const definitions = tools.map((tool) => tool.definition);
type Call = Extract<ReturnType<(typeof tools)[number]["parse"]>, { ok: true }>;

function current(document: VersionedDocument) {
  const found = document.read();
  if (found === "damaged") throw new Error("Damaged document");
  return found;
}
function snapshot(documents: AgentDocuments) {
  const superpins = current(documents.superpins);
  const nests = current(documents.nests);
  const groups = current(documents.groups);
  const pins: SuperpinsDocument = superpins
    ? JSON.parse(superpins.body.toString())
    : { version: 1, threadKeys: [] };
  const choices: ThreadNestsDocument = nests ? JSON.parse(nests.body.toString()) : emptyNests;
  const links: GroupLinksDocument = groups
    ? JSON.parse(groups.body.toString())
    : { version: 1, outer: {} };
  return { superpins, nests, groups, keys: pins.threadKeys, choices, links: links.outer };
}
type Snapshot = ReturnType<typeof snapshot>;

function read(
  { keys, choices, links }: Snapshot,
  filter: Extract<Call, { name: "read_arrangement" }>["args"],
) {
  const { threadKey, groupId, offset = 0 } = filter;
  const entries = [
    ...keys
      .map((key, index) => ({ kind: "superpin", threadKey: key, index }))
      .filter((row) => !groupId && (!threadKey || threadKey === row.threadKey)),
    ...Object.entries(choices.entries)
      .filter(
        ([key, entry]) =>
          !groupId &&
          entry.choice !== "cleared" &&
          (!threadKey || key === threadKey || entry.choice === threadKey),
      )
      .map(([threadKey, { choice }]) => ({ kind: "nest", threadKey, choice })),
    ...Object.entries(links)
      .filter(([key, outer]) => !threadKey && (!groupId || key === groupId || outer === groupId))
      .map(([groupId, outerGroupId]) => ({ kind: "group", groupId, outerGroupId })),
  ];
  const items = entries.slice(offset, offset + 25);
  const pageLength = items.length;
  while (items.length && Buffer.byteLength(JSON.stringify(items)) > 32768) items.pop();
  if (pageLength && !items.length) return failure("LIMIT");
  const remaining = Math.max(0, entries.length - offset - items.length);

  return {
    ok: true as const,
    items,
    total: entries.length,
    sizeTruncated: items.length < pageLength,
    offset,
    remaining,
    complete: remaining === 0 && offset === 0,
    nextOffset: remaining ? offset + items.length : null,
  };
}

function position(keys: readonly string[], key: string) {
  const index = keys.indexOf(key);
  return index < 0
    ? null
    : { previousThreadKey: keys[index - 1] ?? null, beforeThreadKey: keys[index + 1] ?? null };
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const digest = (value: string) => NodeCrypto.createHash("sha256").update(value).digest("hex");

function unchecked(change: Change, keys: readonly string[]) {
  if (change.kind === "group")
    return [
      {
        fact: "liveGroups",
        meaning:
          "Check T3 for unarchived members of both groups. A missing group can hide the link.",
      },
    ];
  const checks = [
    {
      fact: "existence",
      meaning:
        "Confirm the thread IDs on their T3 computers. Missing or archived threads do not appear.",
    },
    {
      fact: "visibility",
      meaning: "Check the current Space and filters. A saved choice can be outside the list.",
    },
  ];
  if (change.kind === "superpin" || keys.includes(change.threadKey)) {
    checks.push({
      fact: "regularPin",
      meaning:
        change.kind === "superpin" && !change.after
          ? "A regular pin may reappear and prevent nesting. Check T3 and remove it there if requested."
          : "Web ignores a regular pin while superpinned. You can remove it with T3's thread tool if requested. The fixed row stays visible when the usual row nests.",
    });
  } else {
    checks.push({
      fact: "regularPin",
      meaning: "Check pins in T3. A regular pin can keep the child out of the nest.",
    });
  }
  if (change.kind === "nest")
    checks.push(
      {
        fact: "group",
        meaning: "Check T3 for the same group or both ungrouped. This tool does not move threads.",
      },
      {
        fact: "status",
        meaning:
          "Check T3 for settled or snoozed rows. They can appear separately. Working and waiting rows can change sections.",
      },
      {
        fact: "starter",
        meaning:
          "Inspect launch links in T3 for cycles or a nested parent. The list flattens chains. Default needs a recorded starter.",
      },
      {
        fact: "captain",
        meaning:
          "Check captain and crew roles in T3. A nest does not change tiles or crew membership.",
      },
      {
        fact: "layout",
        meaning: "In the app enable Nest started threads and leave project folders to see nests.",
      },
    );
  return checks;
}

type Write = Exclude<Call, { name: "read_arrangement" }>;
function apply(
  documents: AgentDocuments,
  state: Snapshot,
  call: Write,
  caller: string | undefined,
  unsafe: (value: unknown) => boolean,
) {
  const { keys, choices, links } = state;
  const records = [state.superpins, state.nests, state.groups].flatMap(
    (doc) => doc?.entry.agentRecords ?? [],
  );
  const key = digest(call.args.requestKey);
  const intent = digest(JSON.stringify([call.name, call.args]));
  const replay = records.find((item) => item.key === key);
  if (replay) {
    if (replay.intent !== intent) return failure("REQUEST_CONFLICT");
    return record.parse(replay).receipt;
  }

  function save(target: keyof AgentDocuments, value: unknown, change: Change, stamp?: number) {
    const data = documents[target].validate(value);
    if (!data) return failure("LIMIT");
    const receipt = {
      ok: true as const,
      changeId: NodeCrypto.randomUUID(),
      caller,
      ...(call.name === "undo_change" ? { undoOf: call.args.changeId } : {}),
      change,
      changed: !equal(change.before, change.after),
      unchecked: unchecked(change, keys),
      retry: `Repeat the same call and requestKey for this receipt while retained (last ${kept} agent writes per document).`,
    };
    if (unsafe(receipt) || !record.safeParse({ key, intent, receipt, stamp }).success)
      return failure("UNAVAILABLE");
    const retained = [
      ...(state[target]?.entry.agentRecords ?? []),
      { key, intent, receipt, stamp },
    ].slice(-kept);
    documents[target].write(data, state[target], sender + "." + receipt.changeId, retained);
    return receipt;
  }

  function superpin(threadKey: string, remove: boolean, before?: string | null) {
    if (before && (before === threadKey || !keys.includes(before)))
      return failure("INVALID_ANCHOR");
    const rest = keys.filter((key) => key !== threadKey);
    const next = remove
      ? rest
      : before
        ? placeSuperpin(rest, threadKey, [threadKey, before])
        : placeSuperpin(before === null ? rest : keys, threadKey);
    return save(
      "superpins",
      { version: 1, threadKeys: next },
      {
        kind: "superpin",
        threadKey,
        before: position(keys, threadKey),
        after: position(next, threadKey),
      },
    );
  }
  function nest(threadKey: string, after: string) {
    const { placed } = nestChoices(choices);
    if (
      after !== "detached" &&
      after !== "cleared" &&
      (after === threadKey || placed[after] || Object.values(placed).includes(threadKey))
    )
      return failure("INVALID_NEST");
    const before = choices.entries[threadKey]?.choice ?? "cleared";
    const next = fitThreadNests(
      withThreadNest(choices, threadKey, after, { now: Date.now(), by: sender }),
    );
    if (!next || !next.entries[threadKey]) return failure("LIMIT");
    return save(
      "nests",
      next,
      { kind: "nest", threadKey, before, after },
      next.entries[threadKey].at,
    );
  }
  function group(groupId: string, after: string | null) {
    const before = links[groupId] ?? null;
    if (after !== null && before !== after && !canPutInside(links, groupId, after))
      return failure("INVALID_GROUP");
    const outer = before === after ? links : withGroupLink(links, groupId, after);
    if ((outer[groupId] ?? null) !== after) return failure("LIMIT");
    return save("groups", { version: 1, outer }, { kind: "group", groupId, before, after });
  }
  switch (call.name) {
    case "set_superpin":
      return superpin(
        call.args.threadKey,
        call.args.action === "remove",
        call.args.beforeThreadKey,
      );
    case "set_thread_nest":
      return nest(
        call.args.threadKey,
        call.args.parentThreadKey ?? (call.args.action === "detach" ? "detached" : "cleared"),
      );
    case "set_group_nest":
      return group(call.args.groupId, call.args.outerGroupId ?? null);
    case "undo_change": {
      const found = records.find((item) => item.receipt.changeId === call.args.changeId);
      if (!found) return failure("UNKNOWN_CHANGE");
      const { receipt, stamp } = record.parse(found);
      if (!receipt.changed) return failure("NO_CHANGE");
      if (records.some((item) => item.receipt.undoOf === receipt.changeId))
        return failure("UNDO_CONFLICT");
      const change = receipt.change;
      switch (change.kind) {
        case "superpin": {
          const { threadKey, before, after } = change;
          if (!equal(position(keys, threadKey), after)) return failure("UNDO_CONFLICT");
          if (!before) return superpin(threadKey, true);
          const { beforeThreadKey, previousThreadKey } = before;
          if (beforeThreadKey) {
            if (!keys.includes(beforeThreadKey)) return failure("UNDO_CONFLICT");
            return superpin(threadKey, false, beforeThreadKey);
          }
          // New pins may have arrived after the old last row.
          const rest = keys.filter((key) => key !== threadKey);
          const previous = previousThreadKey === null ? -1 : rest.indexOf(previousThreadKey);
          if (previousThreadKey && previous < 0) return failure("UNDO_CONFLICT");
          return superpin(threadKey, false, rest[previous + 1] ?? null);
        }
        case "nest": {
          const entry = choices.entries[change.threadKey];
          if (entry?.at !== stamp || entry?.by !== sender || entry.choice !== change.after)
            return failure("UNDO_CONFLICT");
          return nest(change.threadKey, change.before);
        }
        case "group":
          if ((links[change.groupId] ?? null) !== change.after) return failure("UNDO_CONFLICT");
          return group(change.groupId, change.before);
      }
    }
  }
}

export function dispatch(
  documents: AgentDocuments,
  name: string,
  args: unknown,
  label: unknown,
  unsafe: (value: unknown) => boolean,
) {
  const start = Date.now();
  const tool = tools.find((tool) => tool.definition.name === name);
  function run() {
    if (!tool) return failure("UNKNOWN_TOOL");
    const call = tool.parse(args);
    if (!call.ok) return call;
    const caller = callerLabel.safeParse(label);
    if (!caller.success) return failure("INVALID_CALLER");
    if (unsafe([args, label])) return failure("INVALID_ARGUMENT");
    if (
      (call.name === "read_arrangement" && call.args.threadKey && call.args.groupId) ||
      (call.name === "set_superpin" &&
        call.args.action === "remove" &&
        call.args.beforeThreadKey) ||
      (call.name === "set_thread_nest" &&
        (call.args.action === "nest") !== !!call.args.parentThreadKey) ||
      (call.name === "set_group_nest" && (call.args.action === "nest") !== !!call.args.outerGroupId)
    )
      return failure("INVALID_ARGUMENT");
    // No await between these reads and the versioned write. App PUTs run on this same event loop.
    const state = snapshot(documents);
    const result =
      call.name === "read_arrangement"
        ? read(state, call.args)
        : apply(documents, state, call, caller.data, unsafe);
    return unsafe(result) ? failure("UNAVAILABLE") : result;
  }
  let result: ReturnType<typeof run>;
  try {
    result = run();
  } catch {
    result = failure("UNAVAILABLE");
  }
  console.error(
    JSON.stringify({
      view: "agent",
      tool: tool?.definition.name ?? "unknown",
      ok: result.ok,
      code: result.ok ? undefined : result.code,
      ms: Date.now() - start,
    }),
  );
  return {
    isError: !result.ok,
    structuredContent: result,
    content: [
      {
        type: "text" as const,
        text: !result.ok
          ? result.message
          : "items" in result
            ? `Showing ${result.items.length} of ${result.total} saved choices.`
            : `${result.changed ? "Saved" : "Already set"}. Change ${result.changeId}. Verify the listed facts in T3 before reporting visibility.`,
      },
    ],
  };
}
