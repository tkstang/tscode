import "~/index.css";
import { EventId, MessageId, RunId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { readNeedsCard } from "@tscode/shared/mobile-spaces/needsCard.logic";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import {
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  pushThreadEvent,
  rejectPendingCommand,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { render } from "../../../../test/render";
import { NeedsCard } from "./NeedsCard";

// The socket is the only fake layer.
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the same fake as upstream's ChatView browser tests, which its config exempts by name
vi.mock(
  "../../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

const NEEDS = [
  "Needs you: Decide · under a minute",
  'D1, pick a supplier (reply "D1 A" or "D1 B")',
  "",
  "Needs you: Approve · under a minute · no rush",
  'D2, print the list (reply "D2 yes" or what to change)',
].join("\n");
const REPLY = `### D1: Supplier\n\n- **A: Local.** It arrives today.\n- **B: Cheaper.** Next week.\n\n${NEEDS}`;

/** Every message of the thread, the user's too, says `text`. */
const saying = (thread: FakeThread, text: string): FakeThread => ({
  ...thread,
  items: thread.items.map((item) =>
    item.type === "assistant_message" || item.type === "user_message" ? { ...item, text } : item,
  ),
});
const cards = () => [...document.querySelectorAll<HTMLElement>("[data-needs-card]")];
const sentTexts = () =>
  dispatchedCommands().flatMap((command) =>
    command.type === "message.dispatch" ? [command.text] : [],
  );
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });

it("sends one reply on the last pick and leaves an unconfirmed send for the user", async () => {
  localStorage.clear();
  using _environment = installFakeEnvironment([saying(threadWithHistory("choices", 1), REPLY)], {
    acceptCommands: true,
    holdCommand: (command) => command.type === "message.dispatch",
  });
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/choices`);
  await button("Write in").nth(1).click();
  await button("B · Cheaper").click();
  await expect.element(button("Send")).toBeEnabled();
  await button("Write in").nth(1).click();
  await button("Yes").dblClick();
  await expect.poll(sentTexts).toEqual(["D1 B, D2 yes"]);
  await expect.element(button("Yes")).toHaveAttribute("aria-pressed", "true");
  await rejectPendingCommand("The provider is off.");
  await expect.element(button("Send again")).toBeEnabled();
  await button("A · Local").click();
  await expect.element(page.getByText("“D1 A, D2 yes”")).toBeVisible();
  expect(sentTexts()).toEqual(["D1 B, D2 yes"]);
});

it.each(["", "D1: "])("names the approved need beside a listed approval (%s)", async (prefix) => {
  const listed = `${prefix}[Maps](t3-thread://v2/desk/maps) merge the branch`;
  const own = "May I email the printer?";
  const report = [listed, prefix + own]
    .map((line) => `Needs you: Approve · under a minute\n${line}`)
    .join("\n\n");
  const send = vi.fn(async () => "failed" as const);
  await using _screen = await render(
    <NeedsCard
      id={`approval-${prefix}`}
      card={readNeedsCard(report, undefined, new Set([listed]))!}
      hideListed
      threadRef={undefined}
      cwd={undefined}
      reply={{ send, edit: () => false }}
      frozen={false}
      scrollTo={() => {}}
    />,
  );
  await button("Yes").click();
  const expected = `${prefix ? "D1, " : ""}${own}: yes`;
  expect(send.mock.calls).toEqual([[expected]]);
  await expect.element(page.getByText(`“${expected}”`)).toBeVisible();
});

it("keeps a failed single answer for explicit Send even after reopening and changing it", async () => {
  const send = vi.fn(async () => "failed" as const);
  const card = readNeedsCard(NEEDS.split("\n\n")[0]!)!;
  const show = () => (
    <NeedsCard
      id="refused"
      card={card}
      threadRef={undefined}
      cwd={undefined}
      reply={{ send, edit: () => false }}
      frozen={false}
      scrollTo={() => {}}
    />
  );
  await using screen = await render(show());
  await button("A").click();
  await expect.element(page.getByText(/Couldn’t send it/)).toBeVisible();
  await screen.rerender(<div />);
  await screen.rerender(show());
  await expect.element(button("A")).toHaveAttribute("aria-pressed", "true");
  await button("B").click();
  await expect.element(button("Send")).toBeEnabled();
  expect(send.mock.calls).toEqual([["D1 A"]]);
  await button("Send").click();
  expect(send.mock.calls).toEqual([["D1 A"], ["D1 B"]]);
});

it("gathers named answers, and sends them as one message that leaves the message box alone", async () => {
  localStorage.clear();
  using _environment = installFakeEnvironment([saying(threadWithHistory("open", 1), REPLY)], {
    acceptCommands: true,
  });
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await expect.element(button("A · Local")).toBeVisible();
  // The user's own message says the same, and stays text.
  expect(cards()).toHaveLength(1);
  await expect.element(button("Send")).toBeDisabled();

  await button("B · Cheaper").click();
  await expect.element(page.getByText("“D1 B”")).toBeVisible();
  // A pick can be changed, or taken back.
  await button("A · Local").click();
  await button("A · Local").click();
  await expect.element(button("Send")).toBeDisabled();
  // D2 can be answered in the user's own words, as each one can.
  expect(document.querySelector("[data-needs-card] input")).toBeNull();
  await button("Write in").nth(1).click();
  // Escape closes the field and goes back to the pencil, so the keyboard can open it again.
  await userEvent.keyboard("{Escape}");
  await expect.element(button("Write in").nth(1)).toHaveFocus();
  expect(document.querySelector("[data-needs-card] input")).toBeNull();
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard("two columns{Enter>5/}");
  await expect.element(button("Send")).toHaveFocus();
  await button("A · Local").click();
  expect(sentTexts()).toEqual([]);

  const box = () => document.querySelector<HTMLElement>(".composer-tiptap")!;
  await userEvent.click(box());
  await userEvent.keyboard("Also this");
  await button("Edit first").click();
  await expect.poll(() => box().innerText).toMatch(/^Also this\s+D1 A\s+D2: two columns$/);
  await button("Yes").click();
  await expect.element(page.getByText("“D1 A, D2 yes”")).toBeVisible();
  expect(sentTexts()).toEqual([]);
  expect(box().innerText).toContain("D2: two columns");
  await button("Write in").nth(1).click();
  await userEvent.keyboard("two columns");
  await button("Send from here instead").click();
  await button("Send").click();
  await expect.poll(sentTexts).toEqual(["D1 A\nD2: two columns"]);
  await expect.element(page.getByText(/^You sent/)).toBeVisible();
  expect(button("A · Local").query()).toBeNull();
  expect(box().innerText).toContain("Also this");

  // A copied selection has the lines, not the card's buttons.
  const message = cards()[0]!.closest(".chat-markdown")!;
  getSelection()!.selectAllChildren(message);
  const copy = new ClipboardEvent("copy", {
    bubbles: true,
    cancelable: true,
    clipboardData: new DataTransfer(),
  });
  message.dispatchEvent(copy);
  expect(copy.clipboardData!.getData("text/plain")).toContain(NEEDS);
});

/** Each reply of the thread closes with other text. */
const replying = (thread: FakeThread, replies: readonly string[]): FakeThread => {
  let next = 0;
  return {
    ...thread,
    items: thread.items.map((item) =>
      item.type === "assistant_message" ? { ...item, text: replies[next++]! } : item,
    ),
  };
};
const showButtons = () =>
  [...document.querySelectorAll<HTMLElement>("button")].filter((element) =>
    /^(?:Show|Hide) what it needed/.test(element.ariaLabel ?? ""),
  );

it("shows only the newest needs, whatever their form, and older ones on request", async () => {
  localStorage.clear();
  const old = "Needs you: Do · a few minutes\nsign in";
  using _environment = installFakeEnvironment(
    [
      replying(threadWithHistory("older", 4), [
        `First, the plan.\n\n${REPLY}`,
        "The list is next.\n\nNeeds you: your approval of the list",
        old,
        `Last, the shop.\n\n${NEEDS}`,
      ]),
    ],
    { acceptCommands: true },
  );
  await page.viewport(1200, 1600);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/older`);
  await expect.element(page.getByText("First, the plan.")).toBeVisible();
  await expect.element(page.getByText("The list is next.")).toBeVisible();
  await expect.element(page.getByText("Needs you, replaced below")).toBeVisible();
  expect(cards()).toHaveLength(1);
  expect(cards()[0]!.closest(".chat-markdown")!.textContent).toContain("Last, the shop.");
  expect(document.body.innerText).not.toContain("your approval of the list");

  // With the keyboard: the plain one comes back as written, and the first one as a card to read.
  expect(showButtons()).toHaveLength(3);
  showButtons()[1]!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Needs you: your approval of the list")).toBeVisible();
  showButtons()[0]!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => cards().length).toBe(2);
  expect(cards()[0]!.querySelectorAll("[aria-pressed]")).toHaveLength(0);
  expect(cards()[0]!.innerText).toContain("A · Local");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => cards().length).toBe(1);
});

it("a reply that replaces needs in sight moves nothing, and they go once out of sight", async () => {
  localStorage.clear();
  const long = Array.from({ length: 12 }, (_, index) => `Line ${index} of the report.`).join(
    "\n\n",
  );
  const thread = replying(
    threadWithHistory("reading", 6),
    Array.from({ length: 6 }, (_, index) => `Report ${index}.\n\n${long}\n\n${REPLY}`),
  );
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await page.viewport(1200, 700);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/reading`);
  await expect.element(button("Yes")).toBeVisible();
  const view = document.querySelector<HTMLElement>(".messages-timeline-scroll")!;
  const scrollBy = (by: number) => {
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: by, bubbles: true }));
    view.scrollTop += by;
  };
  scrollBy(-260);
  const card = cards().at(-1)!;
  const top = () => Math.round(card.getBoundingClientRect().top);
  await expect
    .poll(() => view.scrollHeight - view.scrollTop - view.clientHeight)
    .toBeGreaterThan(200);
  const [before, height] = [top(), card.offsetHeight];

  const [run, item] = [thread.runs.at(-1)!, thread.items.at(-1)!];
  const push = (type: string, payload: object) =>
    pushThreadEvent({
      id: EventId.make(`event-${type}`),
      type,
      threadId: thread.id,
      occurredAt: item.updatedAt,
      payload,
    } as never);
  push("run.created", { ...run, id: RunId.make("next"), ordinal: run.ordinal + 1 });
  push("turn-item.updated", {
    ...item,
    id: TurnItemId.make("next"),
    messageId: MessageId.make("next"),
    runId: RunId.make("next"),
    ordinal: item.ordinal + 1,
    text: `The newest.\n\n${NEEDS}`,
  });
  // The one in sight keeps its place and its size, to read, and can't be answered.
  await expect.poll(() => card.querySelectorAll("[aria-pressed]:enabled").length).toBe(0);
  expect(top()).toBe(before);
  expect(card.offsetHeight).toBe(height);

  // Out of sight it goes, and what is on the screen stays where it is.
  scrollBy(-900);
  await expect.poll(() => document.body.innerText).toContain("Line 3 of the report.");
  await expect.poll(() => card.isConnected).toBe(false);
  const line = [...document.querySelectorAll<HTMLElement>(".chat-markdown p")].find((element) => {
    const { top: at } = element.getBoundingClientRect();
    return at > 150 && at < 400;
  })!;
  const at = line.getBoundingClientRect().top;
  scrollBy(-40);
  await expect.poll(() => Math.round(line.getBoundingClientRect().top - at)).toBe(40);
});
