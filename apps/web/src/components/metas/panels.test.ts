// Custom (tkstang/metas-panels)
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { selectThreadRightPanelState, useRightPanelStore } from "../../rightPanelStore";
import { useClosedViewStore } from "../../closedViewStore";

it("restores only singleton ids and lets version 17 discard unknown tabs on downgrade", async () => {
  const ref = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("chat") };
  const panel = useRightPanelStore.getState();
  panel.open(ref, "files");
  panel.open(ref, "meta-details");
  panel.open(ref, "meta-files");
  const { persist } = useRightPanelStore;
  const { name, storage, version } = persist.getOptions();
  const saved = await storage!.getItem(name!);
  const read = () => selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref);
  expect(saved!.version).not.toBe(17);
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
  expect(closed!.version).not.toBe(3);
  await history.rehydrate();
  expect(useClosedViewStore.getState().entries).toHaveLength(2);

  // Rename the two new kinds to make them unknown to this build's real migration.
  const unknown = JSON.parse(JSON.stringify(saved).replaceAll("meta-", "future-"));
  try {
    await storage!.setItem(name!, unknown);
    await persist.rehydrate();
    expect(read().activeSurfaceId).toBe("future-files");
    await options.storage!.setItem(
      options.name!,
      JSON.parse(JSON.stringify(closed).replaceAll("meta-", "future-")),
    );
    history.setOptions({ version: 3 });
    await history.rehydrate();
    expect(useClosedViewStore.getState().entries).toEqual([]);
    persist.setOptions({ version: 17 });
    await persist.rehydrate();
    expect(read()).toMatchObject({
      isOpen: true,
      activeSurfaceId: "files",
      surfaces: [{ id: "files", kind: "files" }],
    });
  } finally {
    history.setOptions({ version: options.version! });
    persist.setOptions({ version: version! });
    useRightPanelStore.setState(useRightPanelStore.getInitialState());
    useClosedViewStore.setState({ entries: [] });
  }
});
