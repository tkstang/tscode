// Custom (tkstang/metas-panels)
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { cdp, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { MetaMarkdown } from "./MetaMarkdown";
import { useSelection } from "./navigation";
import { useReader } from "./reader";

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
