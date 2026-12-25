import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { collectAssistantCitations } from "@t3tools/shared/assistantCitations";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render, type Screen } from "../../../test/render";
import { sendToThread, type SendOutcome } from "./overviewSend";
import { OverviewSendSurface } from "./OverviewSendSurface";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the Home page's context needs a connected server, and the box only opens threads with it
vi.mock("./HomePage", () => ({ useHome: () => ({}) }));
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- side chats need a connected server and aren't used here
vi.mock("../chat/useSideChat", () => ({ useSideChat: () => ({}) }));
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- holds a send open and picks its outcome, which no local server can do on demand
vi.mock("./overviewSend", { spy: true });

const captain = {
  ref: { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("captain") },
  title: "Captain",
};

function report() {
  return (
    <OverviewSendSurface source={{ captain, runId: "run" }}>
      <ul
        data-assistant-citation-source="report"
        data-assistant-citation-environment="env"
        data-assistant-citation-thread="captain"
      >
        <li>
          <strong>A:</strong>
          <span>Review the patch</span>
          <span data-markdown-copy="https://app.t3.codes/threads/env/other">Other</span>
        </li>
      </ul>
    </OverviewSendSurface>
  );
}

async function cite(screen: Screen, text: string) {
  const line = screen.getByText("Review the patch", { exact: true }).element();
  const node = line.firstChild!;
  line.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, isPrimary: true }));
  document.getSelection()!.setBaseAndExtent(node, 0, node, text.length);
  window.dispatchEvent(new PointerEvent("pointerup", { isPrimary: true }));
  window.dispatchEvent(new MouseEvent("mouseup"));
  await screen.getByRole("button", { name: "Cite" }).click();
  await expect.element(screen.getByText(`“${text}”`)).toBeVisible();
}

it("locks the answer, quote and recipient until a failed send returns the draft", async () => {
  const pending = Promise.withResolvers<SendOutcome>();
  const send = vi.mocked(sendToThread).mockReset().mockReturnValue(pending.promise);
  await using screen = await render(report());
  await cite(screen, "Review");
  const field = screen.getByRole("textbox");
  const target = screen.getByRole("combobox", { name: "Send to" });
  const remove = screen.getByRole("button", { name: "Remove the quote" });
  await field.fill("Why?");
  await userEvent.keyboard("{Enter}");
  expect(send).toHaveBeenCalledOnce();
  await userEvent.keyboard("more{Enter}");
  await expect.element(field).toHaveValue("Why?");
  await expect.element(target).toBeDisabled();
  await expect.element(remove).toBeDisabled();
  expect(send).toHaveBeenCalledOnce();

  pending.resolve("failed");
  await expect.element(screen.getByRole("status")).toBeVisible();
  await expect.element(field).toHaveValue("Why?");
  await expect.element(target).toBeEnabled();
  await remove.click();
  await field.click();
  await userEvent.keyboard("{End} Try again");
  await expect.element(field).toHaveValue("Why? Try again");
});

it("displays and sends the latest citation from the same spot on a line", async () => {
  const send = vi.mocked(sendToThread).mockReset().mockResolvedValue("sent");
  await using screen = await render(report());
  await cite(screen, "Review");
  await cite(screen, "Review the patch");
  await screen.getByRole("button", { name: "Send", exact: true }).click();
  expect(send).toHaveBeenCalledOnce();
  expect(collectAssistantCitations(send.mock.calls[0]![1])).toMatchObject([
    { citation: { text: "Review the patch" } },
  ]);
});

it("keeps the draft and unconfirmed-send warning when the same choice is reopened", async () => {
  const send = vi.mocked(sendToThread).mockReset().mockResolvedValue("unknown");
  await using screen = await render(report());
  const choice = screen.getByText("A:");
  const field = screen.getByRole("textbox");
  await choice.click({ modifiers: ["Meta"] });
  await userEvent.keyboard(" with edits{Enter}");
  await expect.element(screen.getByRole("status")).toBeVisible();
  await choice.click({ modifiers: ["Meta"] });
  await field.click();
  await userEvent.keyboard("{Enter}");
  expect(send).toHaveBeenCalledOnce();
  await expect.element(field).toHaveValue("A with edits");
  await expect.element(screen.getByRole("status")).toBeVisible();
});
