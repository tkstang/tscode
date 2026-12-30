// oxlint-disable effecttsgo/global-date -- voice runs outside Effect; tests pass its clock and fake its timers
import { describe, expect, it } from "vite-plus/test";

import { getActivity, holdsWindow } from "./activity.logic.ts";
import { ActGate } from "./gate.logic.ts";
import type { VoiceActRequest } from "./intents.logic.ts";
import { HandleTable } from "./handles.logic.ts";
import { readThread } from "./documents.logic.ts";
import { findThreads, getAttention, getThreadStatus } from "./readTools.logic.ts";
import { createToolHost } from "./toolHost.logic.ts";
import type {
  VoiceFileRead,
  VoiceMachine,
  VoiceOpenThread,
  VoiceReads,
  VoiceThreadItem,
  VoiceThreadState,
} from "./voiceReads.logic.ts";

const NOW = Date.parse("2026-12-18T17:00:00Z");
const LA = "America/Los_Angeles";

const machines: VoiceMachine[] = [
  { environmentId: "studio", label: "Studio", connected: true, expectedOffline: false },
  { environmentId: "server", label: "Server", connected: true, expectedOffline: false },
  { environmentId: "laptop", label: "Laptop", connected: false, expectedOffline: false },
  { environmentId: "dev", label: "Dev", connected: false, expectedOffline: true },
];

function item(
  threadId: string,
  overrides: Partial<VoiceThreadItem> & Pick<VoiceThreadItem, "title" | "kind">,
): VoiceThreadItem {
  const environmentId = overrides.environmentId ?? "studio";
  return {
    key: `${environmentId}:${threadId}`,
    environmentId,
    threadId,
    machine: environmentId === "server" ? "Server" : "Studio",
    createdAt: "2026-12-17T10:00:00Z",
    updatedAt: "2026-12-18T15:00:00Z",
    ...overrides,
  };
}

const EMPTY_STATE: VoiceThreadState = { messages: [], runs: [], questions: [], items: [] };

function fakeReads(
  items: VoiceThreadItem[],
  options: {
    readonly states?: Record<string, VoiceThreadState | "thread-unavailable">;
    readonly search?: Record<string, readonly string[] | "unavailable">;
    /** Threads Thomas hides. */
    readonly hidden?: readonly VoiceThreadItem[];
    /** What is on the machine, by path or attachment ID. */
    readonly files?: Record<string, VoiceFileRead>;
  } = {},
): VoiceReads & { readonly searched: string[]; readonly opened: string[] } {
  const searched: string[] = [];
  const opened: string[] = [];
  const open = async (name: string): Promise<VoiceFileRead> => {
    opened.push(name);
    return options.files?.[name] ?? { error: "file-missing" };
  };
  return {
    searched,
    opened,
    files: {
      folder: () => "/Users/me/app",
      read: (_environmentId, _folder, path) => open(path),
      attachment: (_environmentId, { id }) => open(id),
    },
    items: () => items,
    reachable: () => [...items, ...(options.hidden ?? [])],
    machines: () => machines,
    read: async (_environmentId, threadId) => options.states?.[threadId] ?? EMPTY_STATE,
    search: async (environmentId, query) => {
      searched.push(`${environmentId}:${query}`);
      const result = options.search?.[environmentId] ?? [];
      return result === "unavailable" ? result : result.map((threadId) => ({ threadId }));
    },
  };
}

describe("get_attention", () => {
  it("lists needs-you then stopped threads up to the limit, and names an unreachable machine", () => {
    const reads = fakeReads([
      item("a", { title: "Retry webhooks", kind: "input", since: "2026-12-18T14:00:00Z" }),
      item("b", { title: "Grok bot", kind: "approval", since: "2026-12-18T12:00:00Z" }),
      item("c", { title: "Build broke", kind: "failed" }),
      item("d", { title: "Index vault", kind: "working" }),
      item("e", { title: "Done thing", kind: "finished" }),
    ]);
    const result = getAttention({ limit: 2 }, reads, new HandleTable());
    expect(result).toMatchObject({
      // The longest wait first.
      needsYou: [{ title: "Grok bot", handle: "t1" }, { title: "Retry webhooks" }],
      failedOrLimited: [],
      counts: { needsYou: 2, failedOrLimited: 1, finished: 1, working: 1 },
      coverage: "partial",
      // A machine that is normally off isn't named.
      coverageSentence: "Coverage is partial: couldn't reach Laptop.",
    });
    expect(getAttention({ limit: 0 }, reads, new HandleTable())).toEqual({
      error: "input-invalid",
    });
    expect(getAttention({ other: 1 }, reads, new HandleTable())).toEqual({
      error: "input-invalid",
    });
  });

  it("says what finished threads need after open requests, within the same limit", async () => {
    const needs = (kind: "approve" | "decide", noRush: boolean, what: string) =>
      [{ kinds: [kind], time: "a few minutes", noRush, what }] as const;
    const reads: VoiceReads = {
      ...fakeReads([
        item("a", { title: "Layout", kind: "quiet" }),
        item("b", { title: "Release", kind: "finished" }),
        item("c", { title: "Asks", kind: "input" }),
        item("d", { title: "Build broke", kind: "failed" }),
        item("e", { title: "Done thing", kind: "finished" }),
      ]),
      replies: () => ({
        needs: new Map([
          ["studio:a", needs("decide", true, "Pick one")],
          ["studio:b", needs("approve", false, "Ship with token=abc123secret")],
          ["studio:h", needs("approve", false, "Something hidden")],
        ]),
        asking: new Set(),
        unreadOn: new Set(["studio"]),
      }),
    };
    const handles = new HandleTable();
    const result = getAttention({ limit: 3 }, reads, handles);
    expect(result).toMatchObject({
      needsYou: [{ title: "Asks" }],
      statedNeeds: [
        {
          title: "Release",
          needs: [{ kinds: ["approve"], time: "a few minutes", what: "Ship with token=•••" }],
        },
        { title: "Layout", needs: [{ kinds: ["decide"], noRush: true, what: "Pick one" }] },
      ],
      failedOrLimited: [],
      counts: { needsYou: 1, statedNeeds: 2, failedOrLimited: 1, finished: 1 },
      coverageSentence: expect.stringMatching(/haven't been checked yet/u),
    });
    // Only here: elsewhere a thread is as it was.
    expect(await getThreadStatus({ thread: "t3" }, reads, handles)).toMatchObject({
      thread: { title: "Layout", status: "quiet" },
    });
    // It is thread text, which on the phone needs his next words before an act, but only once.
    const host = createToolHost({ reads, handles, timeZone: () => LA, newTurnAfterReading: true });
    expect(host.carriesThreadText?.("get_attention", result)).toBe(true);
    const again = getAttention({ limit: 3 }, reads, handles);
    expect(host.carriesThreadText?.("get_attention", again)).toBe(false);
  });

  it("says what a thread left open while it works on, or after it failed, once", () => {
    const need = { kinds: ["decide"], time: null, noRush: false, what: "Which day?" } as const;
    const kinds = { a: "working", b: "working", c: "failed", d: "input", e: "quiet" } as const;
    const result = getAttention(
      {},
      {
        ...fakeReads([
          ...Object.entries(kinds).map(([id, kind]) => item(id, { title: id, kind })),
          // Delegated by b, which carries only what T3 itself asks.
          item("child", { title: "child", kind: "working", inside: true }),
          item("quiet-child", { title: "quiet-child", kind: "finished", inside: true }),
        ]),
        machines: () => machines.filter((machine) => machine.connected),
        replies: () => ({
          questionsStale: true,
          needs: new Map(
            [...Object.keys(kinds), "child", "quiet-child"].map((id) => [`studio:${id}`, [need]]),
          ),
          // What b's last reply said was before the work it does now.
          asking: new Set(["studio:a", "studio:c", "studio:d", "studio:e", "studio:child"]),
          unreadOn: new Set(),
        }),
      },
      new HandleTable(),
    );
    expect(result).toMatchObject({
      coverage: "partial",
      coverageSentence: expect.stringMatching(/open questions may be missing/iu),
      needsYou: [{ title: "d" }],
      statedNeeds: [
        { title: "c", status: "failed", needs: [{ what: "Which day?" }] },
        { title: "a", status: "working", needs: [{ what: "Which day?" }] },
        { title: "child", status: "working" },
        // Settled, it may have failed: it isn't called finished.
        { title: "e", status: "quiet" },
      ],
      failedOrLimited: [],
      counts: { needsYou: 1, statedNeeds: 4, failedOrLimited: 0, working: 1 },
    });
  });

  it("names the subagent asking on its parent's row, without a row of its own", () => {
    const reads = fakeReads([
      item("p", { title: "Voice notes", kind: "approval", askedBy: ["studio:r"] }),
      item("r", { title: "Check retention", kind: "approval", inside: true }),
      item("f", { title: "Failed helper", kind: "failed", inside: true }),
    ]);
    const result = getAttention({}, reads, new HandleTable());
    expect(result).toMatchObject({
      needsYou: [{ title: "Voice notes", askedBy: [{ handle: "t2", title: "Check retention" }] }],
      failedOrLimited: [],
      counts: { needsYou: 1, failedOrLimited: 0 },
    });
  });
});

describe("find_threads", () => {
  const items = [
    item("a", { title: "Retry webhook deliveries", kind: "input", environmentId: "server" }),
    item("b", { title: "Webhook docs", kind: "quiet" }),
    item("c", { title: "Index the vault", kind: "working" }),
  ];

  it("ranks title words first, then message matches, and flags a tie", async () => {
    const tie = await findThreads(
      { description: "the webhook one" },
      fakeReads(items),
      new HandleTable(),
    );
    expect(tie).toMatchObject({
      ambiguous: true,
      // Same overlap: the one waiting on Thomas first.
      candidates: [{ title: "Retry webhook deliveries" }, { title: "Webhook docs" }],
    });
    const byMessage = await findThreads(
      { description: "backlinks", limit: 1 },
      fakeReads(items, { search: { studio: ["c"] } }),
      new HandleTable(),
    );
    expect(byMessage).toMatchObject({
      ambiguous: false,
      candidates: [{ title: "Index the vault" }],
    });
  });

  it("searches each connected machine once, and says which couldn't be searched", async () => {
    const reads = fakeReads(items, { search: { server: "unavailable" } });
    const result = await findThreads({ description: "vault" }, reads, new HandleTable());
    expect(reads.searched).toEqual(["studio:vault", "server:vault"]);
    expect(result).toMatchObject({
      candidates: [{ title: "Index the vault" }],
      coverageSentence: "Messages on Server couldn't be searched.",
    });
    const short = fakeReads(items);
    await findThreads({ description: "ui" }, short, new HandleTable());
    expect(short.searched).toEqual([]);
  });
});

describe("get_thread_status", () => {
  const question: VoiceThreadState = {
    ...EMPTY_STATE,
    messages: [
      { id: "msg-1", role: "user", at: "2026-12-18T10:00:00Z", text: "first" },
      { id: "msg-2", role: "assistant", at: "2026-12-18T10:01:00Z", text: "second" },
      { id: "msg-3", role: "user", at: "2026-12-18T10:02:00Z", text: "third" },
      {
        id: "msg-4",
        role: "assistant",
        at: "2026-12-18T10:03:00Z",
        text: "Use token=abc123secret here",
      },
    ],
    pending: {
      kind: "question",
      requestId: "req-1",
      answerable: true,
      questions: [
        {
          id: "backoff",
          header: "Backoff",
          required: true,
          text: "Which backoff?",
          options: [{ label: "Exponential", description: "5 tries" }],
          multiSelect: false,
          allowFreeText: true,
        },
      ],
    },
  };

  it("gives the question, its options and the last three messages, redacted", async () => {
    const handles = new HandleTable();
    const reads = fakeReads([item("a", { title: "Retry webhooks", kind: "input" })], {
      states: { a: question },
    });
    await findThreads({ description: "webhooks" }, reads, handles);
    const result = await getThreadStatus({ thread: "t1" }, reads, handles);
    expect(result).toMatchObject({
      thread: { title: "Retry webhooks", status: "input" },
      pending: {
        kind: "question",
        questions: [{ text: "Which backoff?", options: [{ label: "Exponential" }] }],
      },
    });
    expect("excerpts" in result && result.excerpts.map((entry) => entry.text)).toEqual([
      "second",
      "third",
      "Use token=••• here",
    ]);
  });

  it("refuses a handle this session didn't issue, and says when the read failed", async () => {
    const handles = new HandleTable();
    const reads = fakeReads([item("a", { title: "Retry webhooks", kind: "approval" })], {
      states: { a: "thread-unavailable" },
    });
    expect(await getThreadStatus({ thread: "t1" }, reads, handles)).toEqual({
      error: "thread-not-found",
    });
    expect(await getThreadStatus({ thread: "a" }, reads, handles)).toEqual({
      error: "input-invalid",
    });
    handles.handle("studio:a");
    expect(await getThreadStatus({}, reads, handles, "t1")).toMatchObject({
      pending: { kind: "needs-you-in-app" },
      excerpts: [],
      excerptsUnavailable: "thread-unavailable",
    });
  });
});

describe("read_thread", () => {
  /** What the model gets, as it gets it. */
  interface Read {
    readonly error?: string;
    readonly item: string;
    readonly part: number;
    readonly parts: number;
    readonly text: string;
    readonly files?: readonly { readonly item: string; readonly name: string }[];
    readonly older: readonly { readonly item: string; readonly begins: string }[];
  }
  const at = "2026-12-18T10:00:00Z";
  const thread = item("a", { title: "Interview prep", kind: "quiet" });
  function reader(
    texts: readonly (string | VoiceThreadState["messages"][number])[],
    files: Record<string, VoiceFileRead> = {},
    of = thread,
  ) {
    const messages = texts.map((text, index) =>
      typeof text === "string" ? { id: `m-${index}`, role: "user" as const, at, text } : text,
    );
    const reads = fakeReads([of], { states: { a: { ...EMPTY_STATE, messages } }, files });
    const handles = new HandleTable();
    const focus = handles.handle(of.key);
    return {
      reads,
      handles,
      read: async (args: object = {}) =>
        (await readThread(args, reads, handles, { focus })) as unknown as Read,
    };
  }

  it("reads a long message in parts with nothing lost, and no secret shown across an edge", async () => {
    const secret = "synthetic-value-0123456789";
    const filler = "x".repeat(3_990);
    const text = `${filler};token=${secret} ${"Question. ".repeat(900)}🎤${"y".repeat(9_001)}`;
    const { read } = reader([text]);
    const first = await read();
    let all = first.text;
    for (let part = 2; part <= first.parts; part += 1) {
      const next = await read({ item: first.item, part });
      expect(next).toMatchObject({ part, parts: first.parts });
      all += next.text;
    }
    expect(first.parts).toBeGreaterThan(4);
    expect(all).toBe(text.replace(secret, "•••"));
    expect(await read({ item: first.item, part: first.parts + 1 })).toMatchObject({
      error: "part-not-found",
    });
    // The newest message may be another by then, so going on needs the item.
    expect(await read({ part: 2 })).toMatchObject({ error: "item-not-found" });
  });

  it("goes back to an older message, from a reading or from a cut excerpt", async () => {
    const long = `Interview document. ${"Tell me more. ".repeat(100)}`;
    const { read, reads, handles } = reader([long, "Here it is again", "Thanks"]);
    const newest = await read();
    expect(newest).toMatchObject({ text: "Thanks", older: [{ begins: "Here it is again" }, {}] });
    expect(await read({ item: newest.older[1]?.item })).toMatchObject({ text: long });
    const status = await getThreadStatus({ thread: "t1" }, reads, handles);
    expect(status).toMatchObject({
      excerpts: [{ cut: true, item: newest.older[1]?.item }, {}, { item: newest.item }],
    });
  });

  it("reads the reply before one that only repeats what the thread needs, with that repeat", async () => {
    const said = (id: string, text: string, runId = "run-2") => ({
      id,
      role: "assistant" as const,
      at,
      text,
      runId,
    });
    const steps = `${"Voice can now read a whole reply. ".repeat(20)}\n\n1. Start voice.\n2. Ask about this thread.\n\nNeeds you: Do · a few minutes\nTest voice in build 13`;
    const asked = { id: "ask", role: "user" as const, at, text: "What should I test?" };
    const full = said("full", steps);
    const repeat = said("repeat", "Needs you: Do · a few minutes\nTest build 13");
    const closing = { text: repeat.text };

    // Two stop checks: the last one says what is needed now.
    const twice = [asked, full, said("first", "**Needs you:** Do · a few minutes"), repeat];
    const { read, reads, handles } = reader(twice);
    const reply = await read();
    expect(reply).toMatchObject({ text: steps, closing, older: [{ begins: asked.text }] });
    expect(await getThreadStatus({ thread: "t1" }, reads, handles)).toMatchObject({
      excerpts: [{ text: asked.text }, { cut: true, item: reply.item }],
      closing,
    });

    // A short reply is a reply, and an earlier run's isn't this one's.
    for (const last of [
      said("done", "Done."),
      said("more", "Needs you: Do · a few minutes\nTest build 13\nThe tests pass."),
      { ...repeat, runId: "run-3" },
    ]) {
      const { text, ...rest } = await reader([asked, full, last]).read();
      expect(text).toBe(last.text);
      expect(rest).not.toHaveProperty("closing");
    }
    expect(await reader([full, asked, repeat]).read()).toMatchObject({ text: repeat.text });
  });

  it("opens what a message links to, names or carries, and nothing the model names itself", async () => {
    const attachments = [
      { type: "file", id: "paste", name: "pasted-text.txt", mimeType: "text/plain", sizeBytes: 9 },
      { type: "image", id: "shot", name: "shot.png", mimeType: "image/png", sizeBytes: 9 },
    ];
    const text =
      "See [the doc](docs/interview.md:12), [plan](<docs/My (old) files/plan.md> 'Plan'), `/Users/me/app/notes/a.txt`, _drafts/report.md, ../other/b.md and _emphasis/c.md_. Not https://github.com/me/app/blob/main/c.md";
    const { read, reads } = reader([{ id: "m", role: "assistant", at, text, attachments }], {
      "docs/interview.md": { text: "First question?", truncated: false },
      "notes/a.txt": { text: "password=hunter2", truncated: true },
      "/Users/me/other/b.md": { error: "file-not-text" },
      paste: { text: "Pasted", truncated: false },
    });
    const { files = [], ...message } = await read();
    expect(message).toMatchObject({ imagesYouCannotSee: 1 });
    expect(files.map((file) => file.name)).toEqual([
      "pasted-text.txt",
      "docs/interview.md",
      "docs/My (old) files/plan.md",
      "/Users/me/app/notes/a.txt",
      "_drafts/report.md",
      "../other/b.md",
      "emphasis/c.md",
    ]);
    const opened = [];
    for (const file of files.filter(({ name }) => !/plan|report|emphasis/u.test(name)))
      opened.push(await read({ item: file.item }));
    expect(opened).toMatchObject([
      { text: "Pasted" },
      { text: "First question?", part: 1, parts: 1 },
      { text: "password=•••", cutOff: expect.any(String) },
      { error: "file-not-text", hint: expect.any(String) },
    ]);
    const before = reads.opened.length;
    for (const args of [
      { item: "docs/interview.md" },
      { item: "/Users/me/app/README.md" },
      { item: "f99" },
      { path: "docs/interview.md" },
    ])
      expect(await read(args)).toHaveProperty("error");
    expect(reads.opened).toHaveLength(before);
  });

  it.each([
    ".env",
    "config/.env.local",
    "deploy/prod.env",
    "~/.ssh/config",
    "~/.SSH/notes.md",
    "docs/../../.aws/notes.txt",
    "~/.ßh/notes.txt",
    "keys/id_ed25519.txt",
    "notes/paßword.txt",
    "recovery-codes.txt",
    "api_keys.csv",
    "service-account.csv",
    "server.pem.txt",
  ])("never opens %s, though a message links to it", async (path) => {
    const { read, reads } = reader([`Read [this](${path})`]);
    const { files } = await read();
    expect(await read({ item: files?.[0]?.item })).toMatchObject({ error: "file-refused" });
    expect(reads.opened).toEqual([]);
  });

  it.each(["~/.zshrc", "~/.claude/settings.json", ".git/config", "src/app.ts", ".notes.md"])(
    "opens documents only, so not %s",
    async (path) => {
      const { read, reads } = reader([`Read [this](${path})`]);
      const { files } = await read();
      expect(await read({ item: files?.[0]?.item })).toMatchObject({ error: "file-not-document" });
      expect(reads.opened).toEqual([]);
    },
  );

  it("says when the thread's machine is away", async () => {
    const { read } = reader(["Hello"], {}, { ...thread, environmentId: "dev" });
    expect(await read()).toMatchObject({ error: "machine-away" });
  });
});

describe("threads Thomas hides", () => {
  const hidden = item("h", { title: "Payroll webhook", kind: "finished" });
  const listed = item("a", { title: "Webhook docs", kind: "finished" });
  const said: VoiceThreadState = {
    ...EMPTY_STATE,
    messages: [
      {
        id: "msg-5",
        role: "assistant",
        at: new Date(NOW - 60_000).toISOString(),
        text: "All done",
      },
    ],
  };
  const reads = fakeReads([listed], {
    hidden: [hidden],
    search: { studio: ["h"] },
    states: { a: said, h: said },
  });
  const recap = { now: NOW, timeZone: LA };

  it("never bring themselves up: waiting, counts, search and recaps leave them out", async () => {
    const results = [
      getAttention({}, reads, new HandleTable()),
      await findThreads({ description: "payroll webhook" }, reads, new HandleTable()),
      await getActivity({ window: { hours: 48 } }, reads, new HandleTable(), recap),
    ];
    expect(results[0]).toMatchObject({ counts: { finished: 1 } });
    expect(JSON.stringify(results)).toContain("Webhook docs");
    expect(JSON.stringify(results)).not.toContain("Payroll");
  });

  it("make every answer about all threads partial while what is hidden isn't known", async () => {
    const limited = { ...fakeReads([listed]), limited: () => true };
    const told = { coverageSentence: expect.stringMatching(/Only threads that need him/u) };
    expect(getAttention({}, limited, new HandleTable())).toMatchObject(told);
    expect(await findThreads({ description: "webhook" }, limited, new HandleTable())).toMatchObject(
      told,
    );
    expect(
      await getActivity({ window: { hours: 48 } }, limited, new HandleTable(), recap),
    ).toMatchObject({ coverage: "partial", ...told });
  });

  it("aren't named when one is the thread open on screen", async () => {
    const host = (...open: VoiceOpenThread[]) =>
      createToolHost({
        reads,
        handles: new HandleTable(),
        timeZone: () => LA,
        openThread: open.length > 0,
        turns: () => [{ id: "u1", notedSince: false, open }],
      });
    const open = (thread: VoiceOpenThread) =>
      host(thread).call("get_open_thread", "", { turn: "u1" });
    expect(await open(listed)).toEqual({
      thread: expect.objectContaining({ handle: "t1", title: "Webhook docs" }),
    });
    const refused = await open(hidden);
    expect(refused).toMatchObject({ error: "open-thread-unavailable" });
    expect(JSON.stringify(refused)).not.toContain("Payroll");
    expect(await open("not-t3")).toMatchObject({ error: "not-a-t3-thread" });
    expect(await open("nothing")).toMatchObject({ error: "no-open-thread" });
    // A read without a thread is about the one focused or looked up last, and about none once a
    // lookup found nothing.
    const before = item("b", { title: "Release notes", kind: "finished" });
    let onScreen: VoiceOpenThread = listed;
    const focused: string[] = [];
    const talk = createToolHost({
      focused: (key) => focused.push(key),
      reads: fakeReads([listed, before]),
      handles: new HandleTable(),
      timeZone: () => LA,
      openThread: true,
      turns: () => [{ id: "u1", notedSince: false, open: [onScreen] }],
    });
    const status = () => talk.call("get_thread_status", "");
    await talk.call("find_threads", JSON.stringify({ description: "release notes" }));
    await talk.call("focus_thread", '{"thread":"t1"}');
    await talk.call("get_open_thread", "", { turn: "u1" });
    expect(await status()).toMatchObject({ thread: { title: "Webhook docs" } });
    expect(focused).toEqual([before.key]);
    await talk.call("focus_thread", '{"thread":"t1"}');
    expect(await status()).toMatchObject({ thread: { title: "Release notes" } });
    onScreen = "nothing";
    await talk.call("get_open_thread", "", { turn: "u1" });
    expect(await status()).toMatchObject({ error: "thread-missing" });
    expect(talk.focus()).toBeUndefined();
    await talk.call("focus_thread", '{"thread":"t1"}');
    await talk.call("get_open_thread", "{", { turn: "u1" });
    expect(await status()).toMatchObject({ error: "thread-missing" });
    expect(talk.focus()).toBeUndefined();
    // A client that can't say what is open doesn't offer it.
    expect(host().instructions()).not.toContain("get_open_thread");
    expect(await host().call("get_open_thread", "")).toEqual({ error: "tool-not-found" });
  });

  it("are left out when hidden while a search or recap is still reading", async () => {
    let shown = [listed, hidden];
    const hides = <T>(result: T) => {
      shown = [listed];
      return Promise.resolve(result);
    };
    const changing = { ...reads, items: () => shown, reachable: () => [listed, hidden] };
    const found = await findThreads(
      { description: "webhook" },
      { ...changing, search: () => hides([{ threadId: "h" }]) },
      new HandleTable(),
    );
    shown = [listed, hidden];
    const recapped = await getActivity(
      { window: { hours: 48 } },
      { ...changing, read: () => hides(said) },
      new HandleTable(),
      recap,
    );
    expect(JSON.stringify([found, recapped])).toContain("Webhook docs");
    expect(JSON.stringify([found, recapped])).not.toContain("Payroll");
  });

  it("stay within reach once raised, so answering one that waited doesn't lose it", async () => {
    const handles = new HandleTable();
    const waiting = { ...hidden, kind: "input" as const };
    // It waits on Thomas, so it is listed; answered, it is hidden again.
    const raised = getAttention({}, fakeReads([listed, waiting]), handles);
    const handle = "needsYou" in raised ? raised.needsYou[0]?.handle : undefined;
    expect(await getThreadStatus({ thread: handle }, reads, handles)).toMatchObject({
      thread: { title: "Payroll webhook" },
    });
    // So does a session about it.
    expect(
      await getActivity({ window: { hours: 48 } }, reads, handles, { ...recap, only: hidden.key }),
    ).toMatchObject({ threads: [{ title: "Payroll webhook", counts: { messages: 1 } }] });
    // A handle voice never gave out still reaches nothing.
    expect(await getThreadStatus({ thread: "t9" }, reads, handles)).toEqual({
      error: "thread-not-found",
    });
  });
});

describe("get_activity", () => {
  const busy: VoiceThreadState = {
    messages: [
      { id: "msg-6", role: "user", at: "2026-12-18T01:00:00Z", text: "old prompt" },
      { id: "msg-7", role: "assistant", at: "2026-12-18T05:00:00Z", text: "Overnight answer" },
    ],
    runs: [
      {
        id: "r1",
        ordinal: 1,
        status: "completed",
        userMessageId: "m1",
        completedAt: "2026-12-18T05:00:00Z",
      },
    ],
    questions: [{ createdAt: "2026-12-18T04:00:00Z", resolvedAt: "2026-12-18T06:00:00Z" }],
    items: [
      { type: "user_message", at: "2026-12-17T20:00:00Z", messageId: "m1", collapsed: false },
      { type: "command_execution", at: "2026-12-18T04:30:00Z", collapsed: false },
    ],
  };

  it("counts only entries inside the local-time window, and names every gap", async () => {
    const reads = fakeReads(
      [
        item("a", { title: "Overnight work", kind: "finished" }),
        item("b", { title: "Unreadable", kind: "quiet", environmentId: "server" }),
        item("c", { title: "Stale", kind: "quiet", updatedAt: "2026-12-10T00:00:00Z" }),
      ],
      { states: { a: busy, b: "thread-unavailable" } },
    );
    // Overnight in Los Angeles: 19:00 on the 17th to 08:00 on the 18th (03:00 to 16:00 UTC).
    const result = await getActivity(
      { window: { preset: "overnight" } },
      reads,
      new HandleTable(),
      {
        now: NOW,
        timeZone: LA,
      },
    );
    expect(result).toMatchObject({
      window: { words: "7 PM yesterday to 8 AM" },
      threads: [
        {
          title: "Overnight work",
          counts: {
            messages: 1,
            runsCompleted: 1,
            questionsAsked: 1,
            questionsAnswered: 1,
            toolCalls: 1,
          },
          excerpts: [{ text: "Overnight answer" }],
        },
      ],
      coverage: "partial",
      coverageSentence: "This recap is partial: couldn't reach Laptop; 1 thread couldn't be read.",
    });
    expect(
      await getActivity({ window: { hours: 99 } }, reads, new HandleTable(), {
        now: NOW,
        timeZone: LA,
      }),
    ).toEqual({ error: "input-invalid" });
  });

  it("holds a window only when the turn items show it, never past a collapsed group", () => {
    const from = Date.parse("2026-12-18T03:00:00Z");
    expect(holdsWindow(busy, from)).toBe(true);
    expect(
      holdsWindow(
        {
          ...busy,
          runs: [{ id: "r2", ordinal: 2, status: "running", userMessageId: "m2" }],
          items: [{ type: "command_execution", at: "2026-12-18T04:30:00Z", collapsed: false }],
        },
        from,
      ),
    ).toBe(false);
    expect(
      holdsWindow(
        { ...busy, items: [{ type: "user_message", at: "2026-12-17T20:00:00Z", collapsed: true }] },
        from,
      ),
    ).toBe(false);
    expect(holdsWindow(EMPTY_STATE, from)).toBe(true);
  });
});

describe("the tool host", () => {
  it("narrows to a thread with focus_thread, then reads it without naming it again", async () => {
    const focused: string[] = [];
    const handles = new HandleTable();
    const host = createToolHost({
      reads: fakeReads([item("a", { title: "Retry webhooks", kind: "input" })]),
      handles,
      timeZone: () => LA,
      focused: (key) => focused.push(key),
    });
    expect(host.definitions().map((tool) => tool.name)).toContain("focus_thread");
    await host.call("find_threads", JSON.stringify({ description: "webhooks" }));
    expect(await host.call("get_thread_status", "")).toMatchObject({
      error: "thread-missing",
      hint: expect.stringContaining("needs thread"),
    });
    expect(await host.call("focus_thread", '{"thread":"t1"}')).toMatchObject({
      focused: { handle: "t1", title: "Retry webhooks" },
    });
    expect(focused).toEqual(["studio:a"]);
    expect(await host.call("get_thread_status", "")).toMatchObject({
      thread: { title: "Retry webhooks" },
    });
    expect(await host.call("get_thread_status", "{not json")).toEqual({ error: "input-invalid" });
  });

  it("offers a single-thread session only its thread's reads, with the thread as t1", async () => {
    const handles = new HandleTable();
    const answered = {
      ...EMPTY_STATE,
      messages: [
        { id: "msg-8", role: "assistant" as const, at: "2026-12-18T15:00:00Z", text: "Done" },
      ],
    };
    const host = createToolHost({
      reads: fakeReads(
        [
          item("a", { title: "Retry webhooks", kind: "input" }),
          item("b", { title: "Another thread", kind: "quiet" }),
        ],
        { states: { a: answered, b: answered } },
      ),
      handles,
      thread: { key: "studio:a", title: "Retry webhooks" },
      timeZone: () => LA,
      now: () => NOW,
    });
    expect(host.definitions().map((tool) => tool.name)).toEqual([
      "get_thread_status",
      "read_thread",
      "get_activity",
      "get_past_conversation",
      "stay_silent",
    ]);
    expect(host.instructions()).toContain('"Retry webhooks" (t1)');
    expect(await host.call("get_attention", "")).toEqual({ error: "tool-not-found" });
    expect(await host.call("get_thread_status", "")).toMatchObject({
      thread: { handle: "t1", title: "Retry webhooks" },
    });
    // The other active thread, and the unreachable Laptop, are no part of this one's recap.
    const recap = await host.call("get_activity", '{"window":{"hours":12}}');
    expect(recap).toMatchObject({
      threads: [{ handle: "t1", title: "Retry webhooks" }],
      gaps: { machines: [], truncated: 0 },
    });
  });

  it("acts at once when Thomas's own latest turn asked", async () => {
    const turn = { id: "u1", overAssistant: false, notedSince: false };
    const submitted: VoiceActRequest[] = [];
    const gate = new ActGate<VoiceActRequest>({
      submitConfirmed: async (request) => {
        submitted.push(request);
        return { ok: true, kind: `${request.kind}, done` };
      },
    });
    const host = createToolHost({
      reads: fakeReads([item("a", { title: "Retry webhooks", kind: "input" })]),
      handles: new HandleTable(),
      timeZone: () => LA,
      acting: {
        gate,
        lastUserTurn: async () => turn,
        currentTurn: () => (turn === undefined ? undefined : { id: turn.id, notedSince: false }),
        launchTarget: async () => ({ code: "machine-not-found" }),
        skills: () => [],
      },
    });
    expect(host.definitions().map((tool) => tool.name)).toContain("take_action");
    expect(host.instructions()).toContain("There is no card or button to confirm");
    expect(host.instructions()).toContain("Voice in T3, right?");
    await host.call("find_threads", JSON.stringify({ description: "webhooks" }));
    expect(
      await host.call("take_action", JSON.stringify({ action: "settle", thread: "t1" }), {
        turn: "u1",
      }),
    ).toEqual({ done: "Settle Retry webhooks, on Studio.", status: "settle, done" });
    expect(submitted).toHaveLength(1);
  });

  it("won't act on the model's call alone: no turn, one over the assistant, or one before a note", async () => {
    let turn:
      | { id: string; text: string; overAssistant?: boolean; notedSince?: boolean }
      | undefined;
    const submitted: VoiceActRequest[] = [];
    const host = createToolHost({
      reads: fakeReads([item("a", { title: "Retry webhooks", kind: "input" })]),
      handles: new HandleTable(),
      timeZone: () => LA,
      acting: {
        gate: new ActGate<VoiceActRequest>({
          submitConfirmed: async (request) => (submitted.push(request), { ok: true, kind: "x" }),
        }),
        lastUserTurn: async () => turn,
        currentTurn: () => (turn === undefined ? undefined : { id: turn.id, notedSince: false }),
        launchTarget: async () => ({ code: "machine-not-found" }),
        skills: () => [],
      },
    });
    await host.call("find_threads", JSON.stringify({ description: "webhooks" }));
    const settle = JSON.stringify({ action: "settle", thread: "t1" });
    expect(await host.call("take_action", settle, { turn: "u0" })).toMatchObject({
      error: "spoke-again",
    });
    turn = { id: "u1", text: "yes", overAssistant: true, notedSince: false };
    expect(await host.call("take_action", settle, { turn: "u1" })).toMatchObject({
      error: "maybe-echo",
    });
    turn = { id: "u2", text: "yes", overAssistant: false, notedSince: true };
    expect(await host.call("take_action", settle, { turn: "u2" })).toMatchObject({
      error: "not-asked",
    });
    // Footing the session didn't report counts against acting.
    turn = { id: "u3", text: "yes" };
    expect(await host.call("take_action", settle, { turn: "u3" })).toMatchObject({
      error: "maybe-echo",
    });
    // A call from a response begun before Thomas's latest turn (or with none) can't act on it.
    turn = { id: "u4", text: "yes", overAssistant: false, notedSince: false };
    expect(await host.call("take_action", settle)).toMatchObject({ error: "not-asked" });
    expect(await host.call("take_action", settle, { turn: "u3" })).toMatchObject({
      error: "spoke-again",
    });
    expect(await host.call("take_action", settle, { turn: "u4" })).toHaveProperty("done");
    expect(submitted).toHaveLength(1);
  });

  it("sends words meant as an answer as a message when the thread asks nothing", async () => {
    const submitted: VoiceActRequest[] = [];
    const handles = new HandleTable();
    const host = createToolHost({
      reads: fakeReads([item("a", { title: "Voice in T3", kind: "working" })]),
      handles,
      timeZone: () => LA,
      acting: {
        gate: new ActGate<VoiceActRequest>({
          submitConfirmed: async (request) => (submitted.push(request), { ok: true, kind: "x" }),
        }),
        lastUserTurn: async () => ({
          id: "u1",
          text: "let that thread know",
          overAssistant: false,
          notedSince: false,
        }),
        currentTurn: () => ({ id: "u1", notedSince: false }),
        launchTarget: async () => ({ code: "machine-not-found" }),
        skills: () => [],
      },
    });
    await host.call("find_threads", JSON.stringify({ description: "voice" }));
    const act = (args: object) =>
      host.call("take_action", JSON.stringify({ thread: "t1", ...args }), { turn: "u1" });
    expect(await act({ action: "answer", answers: [{ options: [1] }] })).toMatchObject({
      error: "no-pending-request",
      hint: expect.stringContaining("reply"),
    });
    expect(await act({ action: "answer", answers: "Testing" })).toMatchObject({
      error: "input-invalid",
      hint: expect.stringContaining("one entry per question"),
    });
    // The focused thread isn't assumed: an act names its own.
    await host.call("focus_thread", '{"thread":"t1"}');
    for (const args of [
      { action: "answer", answers: [{ question: 1, text: "Go ahead" }] },
      { action: "reply", text: "Go ahead" },
    ])
      expect(await act({ ...args, thread: undefined })).toMatchObject({
        error: "thread-missing",
        hint: expect.stringContaining("needs thread"),
      });
    expect(submitted).toEqual([]);
    expect(
      await act({ action: "answer", answers: [{ question: 1, text: "Testing across threads" }] }),
    ).toHaveProperty("done");
    expect(submitted).toMatchObject([{ kind: "reply", text: "Testing across threads" }]);
    // Told of a request here that is settled since: the same words could mean something new.
    handles.asked.add("studio:a");
    const late = await act({ action: "answer", answers: [{ text: "Yes" }] });
    expect(late).toMatchObject({ error: "request-gone" });
    expect(submitted).toHaveLength(1);
  });

  it("won't act when Thomas speaks again, or the session ends, while the act is being built", async () => {
    let latest: { id: string; notedSince: boolean } | undefined = { id: "u1", notedSince: false };
    const host = createToolHost({
      reads: fakeReads([item("a", { title: "Retry webhooks", kind: "input" })]),
      handles: new HandleTable(),
      timeZone: () => LA,
      acting: {
        gate: new ActGate<VoiceActRequest>({
          submitConfirmed: async () => ({ ok: true, kind: "x" }),
        }),
        // By the time the act is built, "wait, no" (u2) is the latest turn.
        lastUserTurn: async () =>
          latest === undefined ? undefined : { ...latest, text: "wait, no", overAssistant: false },
        currentTurn: () => latest,
        launchTarget: async () => ({ code: "machine-not-found" }),
        skills: () => [],
      },
    });
    await host.call("find_threads", JSON.stringify({ description: "webhooks" }));
    const settle = JSON.stringify({ action: "settle", thread: "t1" });
    latest = { id: "u2", notedSince: false };
    expect(await host.call("take_action", settle, { turn: "u1" })).toMatchObject({
      error: "spoke-again",
    });
    latest = undefined;
    expect(await host.call("take_action", settle, { turn: "u2" })).toMatchObject({
      error: "spoke-again",
    });
  });
});
