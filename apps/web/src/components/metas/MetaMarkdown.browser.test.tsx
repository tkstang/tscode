// Custom (tkstang/metas-panels)
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { cdp, userEvent } from "vite-plus/test/browser";
import { fakeTimers, render } from "../../../test/render";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { parseDetails, parseIndex } from "./contract";
import { MetaMarkdown } from "./MetaMarkdown";
import { MetaPanel } from "./MetaPanel";
import { openMeta, useSelection } from "./navigation";
import { useReader } from "./reader";
import { useMetasOnce, useMetasOnOpen, useThreadMeta } from "./useMetas";

const threadRef = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("chat") };
const commit = "a".repeat(40);

function SelectedFile() {
  const selected = useSelection(threadRef);
  return <output>{JSON.stringify(selected?.file)}</output>;
}

it("keeps remote images and escaping links inert and opens relative files at the displayed commit", async () => {
  const session = cdp();
  const requests: string[] = [];
  const sent = ({ request }: { request: { url: string } }) => {
    if (/outside\.invalid|outside\.md/.test(request.url)) requests.push(request.url);
  };
  session.on("Network.requestWillBeSent", sent);
  await session.send("Network.enable");
  try {
    await using screen = await render(
      <>
        <MetaMarkdown
          threadRef={threadRef}
          selection={{ id: "harbor", back: [] }}
          source="plans/release.md"
          commit={commit}
          visible
          text={
            "![Remote](https://outside.invalid/remote.png) ![Relative protocol](//outside.invalid/image.png) [Escape](../../outside.md) [Flow](../designs/flow.md:12)"
          }
        />
        <SelectedFile />
      </>,
    );
    expect(screen.container.textContent).toContain("Escape");
    expect(screen.container.querySelector("a, img")).toBeNull();
    expect(screen.container.querySelectorAll("button")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Flow" }));
    expect(screen.container.querySelector("output")?.textContent).toBe(
      JSON.stringify({ commit, path: "designs/flow.md" }),
    );
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, threadRef)
        .activeSurfaceId,
    ).toBe("meta-files");
    expect(requests).toEqual([]);
  } finally {
    session.off("Network.requestWillBeSent", sent);
    await session.send("Network.disable");
    useRightPanelStore.setState(useRightPanelStore.getInitialState());
  }
});

it("drops cached replies when another tab clears the reader", () => {
  const key = "tkstang:metas:reader";
  const update = () =>
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  const saved = localStorage.getItem(key);
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ address: "https://reader.invalid", token: "metas_reader_demo" }),
    );
    update();
    const reader = useReader.getState();
    expect(reader.hasToken).toBe(true);
    reader.index.store.setState({ data: new Map() });
    localStorage.removeItem(key);
    update();
    expect(useReader.getState().hasToken).toBe(false);
    expect(reader.index.store.getState().data).toBeNull();
  } finally {
    if (saved === null) localStorage.removeItem(key);
    else localStorage.setItem(key, saved);
    update();
  }
});

it.each(["", " [a](b)"])("shows Markdown nested too deeply as plain text%s", async (link) => {
  const text = "*a ".repeat(400) + link + " b*".repeat(400);
  await using screen = await render(
    <MetaMarkdown
      threadRef={threadRef}
      selection={{ id: "harbor", back: [] }}
      commit={commit}
      visible
      text={text}
    />,
  );
  expect(screen.container.querySelector("pre")?.textContent).toBe(text);
});

it("moves focus to a linked Meta's heading, but never away from typing", async () => {
  const key = "tkstang:metas:reader";
  const update = () =>
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  const fetch = vi.spyOn(window, "fetch").mockRejectedValue(new TypeError("offline"));
  localStorage.setItem(
    key,
    JSON.stringify({ address: "https://reader.invalid", token: "metas_reader_demo" }),
  );
  update();
  const since = "2026-01-02T00:00:00Z";
  const meta = (id: string) => ({
    id,
    alias: id,
    name: id,
    description: "",
    kind: "project",
    revision: 1,
    lastActivityAt: since,
    closed: null,
    sessions: [],
    parents: [],
    children: [],
  });
  const reader = useReader.getState();
  const answer = (id: string) =>
    reader.details(id).store.setState({
      data: parseDetails(
        {
          meta: meta(id),
          workspaceCommit: commit,
          checkpoint: null,
          rollup: null,
          openTasks: [],
          proposals: [],
          inboxWaiting: 0,
        },
        id,
      ),
    });
  reader.index.store.setState({
    data: parseIndex({ generatedAt: since, metas: ["one", "two", "three"].map(meta) }),
  });
  openMeta(threadRef, { id: "one", back: [] });
  answer("one");
  try {
    await using screen = await render(
      <>
        <textarea aria-label="Message" />
        <MetaPanel
          threadRef={threadRef}
          visible
          Content={(props) => (
            <h2 ref={props.headingRef} tabIndex={-1}>
              {props.meta.name}
            </h2>
          )}
        />
      </>,
    );
    openMeta(threadRef, { id: "two", back: ["one"] });
    answer("two");
    await expect.poll(() => document.activeElement?.textContent).toBe("two");
    openMeta(threadRef, { id: "three", back: ["one", "two"] });
    const message = screen.getByRole("textbox", { name: "Message" });
    await userEvent.type(message, "hel");
    answer("three");
    await expect.poll(() => screen.container.querySelector("h2")?.textContent).toBe("three");
    await userEvent.keyboard("lo");
    await expect.element(message).toHaveValue("hello");
  } finally {
    fetch.mockRestore();
    localStorage.removeItem(key);
    update();
    useRightPanelStore.setState(useRightPanelStore.getInitialState());
  }
});

it("stops asking during an outage once no part of Metas is on screen", async () => {
  const key = "tkstang:metas:reader";
  const update = () =>
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  localStorage.setItem(
    key,
    JSON.stringify({ address: "https://reader.invalid", token: "metas_reader_demo" }),
  );
  update();
  const fetch = vi.spyOn(window, "fetch").mockRejectedValue(new TypeError("offline"));
  const Chat = () => {
    useMetasOnOpen(threadRef);
    return null;
  };
  const Launcher = () => {
    useMetasOnce(true);
    return null;
  };
  const Section = () => {
    useThreadMeta(threadRef);
    return null;
  };
  try {
    using _timers = fakeTimers();
    await using screen = await render(<Chat />);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    // The launcher opens too soon after a failed read: it waits for its turn, once.
    await useReader.getState().index.load(undefined, true);
    await vi.advanceTimersByTimeAsync(10_000);
    await screen.rerender(
      <>
        <Chat />
        <Launcher />
      </>,
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(3);
    await screen.rerender(
      <>
        <Chat />
        <Section />
      </>,
    );
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(5);
  } finally {
    fetch.mockRestore();
    localStorage.removeItem(key);
    update();
  }
});
