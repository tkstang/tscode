// Custom (tkstang/metas-panels)
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { selectThreadRightPanelState, useRightPanelStore } from "../../rightPanelStore";
import { useClosedViewStore } from "../../closedViewStore";

it("round trips singleton tabs and closed history under versions distinct from upstream", async () => {
  const ref = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("chat") };
  const panel = useRightPanelStore.getState();
  panel.open(ref, "files");
  panel.open(ref, "meta-details");
  panel.open(ref, "meta-files");
  const { persist } = useRightPanelStore;
  const { name, storage } = persist.getOptions();
  const saved = await storage!.getItem(name!);
  const read = () => selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref);
  expect(saved!.version).toBeLessThan(0);
  // Coming from T3's own version: without the known terminals, a closed one would keep its tab.
  const terminals = { [scopedThreadKey(ref)]: { ids: ["one"], snapshotId: "server" } };
  await storage!.setItem(name!, {
    state: {
      ...saved!.state,
      terminalObservationsByThreadKey: {
        ...terminals,
        empty: null,
        damaged: { snapshotId: "server" },
      },
    } as never,
    version: -saved!.version!,
  });
  await persist.rehydrate();
  expect(useRightPanelStore.getState().terminalObservationsByThreadKey).toEqual(terminals);
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  await storage!.setItem(name!, saved!);
  await persist.rehydrate();
  expect(read().surfaces).toEqual([
    { id: "files", kind: "files" },
    { id: "meta-details", kind: "meta-details" },
    { id: "meta-files", kind: "meta-files" },
  ]);
  expect(read().activeSurfaceId).toBe("meta-files");
  panel.closeSurface(ref, "meta-files");
  panel.closeSurface(ref, "meta-details");
  expect(
    useClosedViewStore
      .getState()
      .entries.map((item) => item.kind === "panel-tab" && item.surface.kind),
  ).toEqual(["meta-details", "meta-files"]);

  const history = useClosedViewStore.persist;
  const options = history.getOptions();
  const closed = await options.storage!.getItem(options.name!);
  expect(closed!.version).toBeLessThan(0);
  useClosedViewStore.setState({ entries: [] });
  await options.storage!.setItem(options.name!, closed!);
  await history.rehydrate();
  expect(useClosedViewStore.getState().entries).toHaveLength(2);

  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  useClosedViewStore.setState({ entries: [] });
});
