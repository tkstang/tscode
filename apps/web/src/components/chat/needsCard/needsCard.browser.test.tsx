import "~/index.css";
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
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";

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
  await button("Yes").click();
  await expect.element(page.getByText("“D1 B, D2 yes”")).toBeVisible();
  // A pick can be changed, or taken back.
  await button("A · Local").click();
  await button("Yes").click();
  await expect.element(page.getByText("“D1 A”")).toBeVisible();
  await button("Other…").click();
  await userEvent.keyboard("two columns");
  expect(sentTexts()).toEqual([]);

  const box = () => document.querySelector<HTMLElement>(".composer-tiptap")!;
  await userEvent.click(box());
  await userEvent.keyboard("Also this");
  await button("Edit first").click();
  await expect.poll(() => box().innerText).toMatch(/^Also this\s+D1 A\s+D2: two columns$/);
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

it("leaves a card without buttons once the user wrote after it", async () => {
  localStorage.clear();
  using _environment = installFakeEnvironment([saying(threadWithHistory("open", 2), REPLY)], {
    acceptCommands: true,
  });
  await page.viewport(1200, 1600);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await expect.poll(() => cards().length).toBe(2);
  const [old, latest] = cards();
  await expect.poll(() => latest!.querySelectorAll("[aria-pressed]").length).toBe(4);
  expect(old!.querySelectorAll("[aria-pressed]")).toHaveLength(0);
  expect(old!.innerText).toContain("A · Local");
});
