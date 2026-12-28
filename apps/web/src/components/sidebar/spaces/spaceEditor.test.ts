// oxlint-disable effecttsgo/node-builtin-import -- the real sync service keeps its files on disk
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { SpaceSnapshot } from "@tscode/shared/mobile-spaces/snapshot";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import {
  directory,
  endpoint,
  fakeTimers,
  threadGroup,
  newDevice,
  readToken,
  served,
  startService,
  stopServices,
  token,
  type Device,
} from "./spaceEditor.testkit";

beforeEach(async () => {
  fakeTimers();
  await startService();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  stopServices();
});

/** Two devices that share Studio and Garden. */
async function pair(): Promise<[Device, Device]> {
  const [one, two] = [newDevice(), newDevice()];
  await one.open();
  one.use().useSidebarSpacesStore.getState().addSpace("Studio", ["studio"]);
  one.use().useSidebarSpacesStore.getState().addSpace("Garden", ["garden"]);
  expect(await one.join()).toBe("shared");
  await two.open();
  expect(await two.join()).toBe("shared");
  expect(two.names()).toEqual(["Studio", "Garden"]);
  return [one, two];
}

const rename = (device: Device, from: string, to: string) =>
  device.use().useSidebarSpacesStore.getState().renameSpace(device.idOf(from), to);

it("keeps both copies after edits made apart, takes the picked one and can put the other back", async () => {
  const [one, two] = await pair();
  one.network("offline");
  rename(one, "Garden", "Orchard");
  one.use().superpinThread("host:mine");
  expect(await one.sync()).toBe("unavailable");
  rename(two, "Garden", "Meadow");
  expect(await two.sync()).toBe("shared");

  one.network("ok");
  expect(await one.sync()).toBe("choose");
  // Nothing else goes out before he picks, and neither copy is touched, also after a restart.
  await one.open();
  await one.start();
  expect(one.use().useSpaceEditing.getState().status).toBe("choose");
  expect(one.names()).toEqual(["Studio", "Orchard"]);
  expect((await served()).content.spaces[1].name).toBe("Meadow");

  expect(await one.pick("theirs")).toBe("shared");
  expect(one.names()).toEqual(["Studio", "Meadow"]);
  // The superpin didn't clash, so it stays and goes out.
  expect((await served("superpins")).content.threadKeys).toEqual(["host:mine"]);

  await one.putBack();
  expect(await two.sync()).toBe("shared");
  expect(two.names()).toEqual(["Studio", "Orchard"]);
  expect(two.use().useSuperpins.getState().keys).toEqual(["host:mine"]);
});

it("doesn't overwrite an edit made on top of a change whose answer was lost", async () => {
  const [one, two] = await pair();
  one.network("lost");
  rename(one, "Garden", "Orchard");
  expect(await one.sync()).toBe("unavailable");
  await two.sync();
  rename(two, "Orchard", "Meadow");
  await two.sync();
  one.network("ok");
  // Its own change arrived, so the other one is simply newer.
  expect(await one.sync()).toBe("shared");
  expect(one.names()).toEqual(["Studio", "Meadow"]);
});

it("shuts out a late request that was sent again", async () => {
  const [one, two] = await pair();
  one.network("late");
  rename(one, "Garden", "Orchard");
  expect(await one.sync()).toBe("unavailable");
  one.network("ok");
  await one.sync();
  await two.sync();
  rename(two, "Orchard", "Meadow");
  await two.sync();
  expect(await one.deliverLate()).toEqual([412]);
  await one.sync();
  expect(one.names()).toEqual(["Studio", "Meadow"]);

  // Now the first request wins, between reading and sending again. He went on editing.
  one.network("late");
  rename(one, "Meadow", "Forest");
  await one.sync();
  rename(one, "Forest", "Vineyard");
  one.network("ok");
  one.meanwhile(async () => expect(await one.deliverLate()).toEqual([204]));
  expect(await one.sync()).toBe("shared");
  expect((await served()).content.spaces.map(nameOf)).toEqual(["Studio", "Vineyard"]);
});

it("gives a Space made again a new id, so an open dialog can't delete it", async () => {
  const [one, two] = await pair();
  const old = two.idOf("Garden");
  one.use().useSidebarSpacesStore.getState().removeSpace(old);
  one.use().useSidebarSpacesStore.getState().addSpace("Garden", ["other"]);
  await one.sync();
  expect(await two.sync()).toBe("shared");
  two.use().useSidebarSpacesStore.getState().removeSpace(old);
  expect(two.names()).toEqual(["Studio", "Garden"]);
  expect(two.idOf("Garden")).not.toBe(old);
});

/** The other device's copy differs in all five places one copy is stored in. */
async function waitingCopy(): Promise<[Device, Device]> {
  const [one, two] = await pair();
  two.use().useSidebarSpacesStore.getState().addSpace("Trip", ["trip"], [], true);
  const trip = two.idOf("Trip");
  two
    .use()
    .useSidebarSpacesStore.getState()
    .setSelection({ spaceId: trip, appliedKeys: ["trip"] });
  const { useSidebarSpacesStore, placeGroup, superpinThread, persistClientSettingsUpdate } =
    one.use();
  rename(one, "Garden", "Orchard");
  // As after undoing "is permanent" on one device: the temporary Space there has the same id.
  useSidebarSpacesStore.getState().addSpace("Voyage", []);
  useSidebarSpacesStore.setState(({ spaces }) => ({
    spaces: spaces.map((space) => (space.name === "Voyage" ? { ...space, id: trip } : space)),
  }));
  useSidebarSpacesStore.getState().setThreadHidden("host:hidden", true);
  useSidebarSpacesStore.getState().setSpaceLook(one.idOf("Studio"), { color: "#123456" });
  placeGroup(threadGroup("inner"), threadGroup("outer"));
  superpinThread("host:pin");
  await persistClientSettingsUpdate((settings) => ({
    ...settings,
    sidebarProjectGroupingMode: "separate",
  }));
  expect(await one.sync()).toBe("grouping");
  expect(await one.pick("mine")).toBe("shared");
  return [one, two];
}

function expectTaken(device: Device) {
  expect(device.names()).toEqual(["Studio", "Orchard", "Voyage", "Trip"]);
  expect(device.idOf("Trip")).not.toBe(device.idOf("Voyage"));
  const app = device.use();
  const { hiddenThreadKeys, selection, spaces } = app.useSidebarSpacesStore.getState();
  expect(hiddenThreadKeys).toEqual(["host:hidden"]);
  expect(spaces[0]?.color).toBe("#123456");
  expect(selection?.spaceId).toBe(device.idOf("Trip"));
  expect(app.useGroupNestingStore.getState().links).toEqual({ inner: "outer" });
  expect(app.useSuperpins.getState().keys).toEqual(["host:pin"]);
  expect(device.saved().sidebarProjectGroupingMode).toBe("separate");
}

it.each(["the app stops between any two saves", "any one save fails"])(
  "ends with the whole copy when %s",
  async (how) => {
    for (let saves = 0; ; saves++) {
      const [, two] = await waitingCopy();
      const before = await served();
      const stops = how !== "any one save fails";
      two.failSaves((count) => (stops ? count >= saves : count === saves));
      await two.sync();
      const interrupted = two.hasFailed();
      if (stops) {
        await two.open();
        // Before anything is finished. It is refused, or it is an edit like any other.
        const { useSidebarSpacesStore } = two.use();
        const waiting = two.use().useSpaceFollow.getState().takingOver;
        useSidebarSpacesStore.getState().setThreadHidden("host:early", true);
        const early = useSidebarSpacesStore.getState().hiddenThreadKeys.includes("host:early");
        expect(early).toBe(!waiting);
        await two.start();
        if (early && interrupted) {
          expect(two.use().useSpaceEditing.getState().status).toBe("choose");
          await two.pick("theirs");
        } else if (early) {
          useSidebarSpacesStore.getState().setThreadHidden("host:early", false);
        }
      }
      two.failSaves(() => false);
      // Cut short, a project grouping that isn't the shared one is asked about.
      if ((await two.sync()) === "grouping") await two.pick("theirs");
      expect(await two.sync()).toBe("shared");
      expectTaken(two);
      // Half a copy must never go out as an edit.
      if (!stops || interrupted) expect(await served()).toEqual(before);
      await two.open();
      expectTaken(two);
      if (!interrupted) {
        expect(saves).toBeGreaterThan(5);
        return;
      }
      await startService();
    }
  },
);

it("keeps what he changes while the service answers or a copy is taken over", async () => {
  const [one, two] = await pair();
  rename(one, "Garden", "Orchard");
  one.meanwhile(() => rename(one, "Orchard", "Vineyard"));
  await one.sync();
  expect((await served()).content.spaces[1].name).toBe("Vineyard");
  two.meanwhile(() => rename(two, "Garden", "Meadow"));
  expect(await two.sync()).toBe("choose");
  expect(two.names()).toEqual(["Studio", "Meadow"]);
  await two.pick("theirs");

  rename(one, "Vineyard", "Forest");
  await one.sync();
  // The copy is written down, and nothing of it is saved yet.
  two.failSaves((count) => count >= 2);
  expect(await two.sync()).toBe("unfinished");
  rename(two, "Studio", "Atelier");
  expect(two.use().useSidebarSpacesStore.getState().addSpace("Trip", [], [], true)).toBeNull();
  two.use().superpinThread("host:early");
  expect(two.names()).toEqual(["Studio", "Forest"]);
  expect(two.use().useSuperpins.getState().keys).toEqual([]);
});

/** One device changed the project grouping and the other hasn't seen it yet. */
async function regrouped(): Promise<[Device, Device]> {
  const [one, two] = await pair();
  await one.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "separate" });
  expect(await one.sync()).toBe("grouping");
  expect((await served()).content.projectGrouping).toBe("repository");
  expect(await one.pick("mine")).toBe("shared");
  return [one, two];
}

it("asks before it shares a project grouping, and shares other changes meanwhile", async () => {
  const [one, two] = await regrouped();
  expect(await two.sync()).toBe("shared");
  expect(two.saved().sidebarProjectGroupingMode).toBe("separate");

  await two.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "repository" });
  rename(two, "Garden", "Orchard");
  expect(await two.sync()).toBe("grouping");
  await one.sync();
  expect(one.names()).toEqual(["Studio", "Orchard"]);
  expect(one.saved().sidebarProjectGroupingMode).toBe("separate");
  expect(await two.pick("theirs")).toBe("shared");
  expect(two.saved().sidebarProjectGroupingMode).toBe("separate");

  // Both have the same again, so the next one just arrives.
  await one.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "repository_path" });
  await one.sync();
  await one.pick("mine");
  expect(await two.sync()).toBe("shared");
  expect(two.saved().sidebarProjectGroupingMode).toBe("repository_path");
  await two.use().stopSpaceEditing();
  expect(two.use().useSpaceEditing.getState().on).toBe(false);
});

it("doesn't share a project grouping that T3 only shows", async () => {
  const [one] = await pair();
  using _error = vi.spyOn(console, "error").mockReturnValue(undefined);
  one.saveSettings(false);
  await one.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "separate" });
  await one.sync();
  expect(await one.pick("mine")).toBe("unsaved");
  expect((await served()).content.projectGrouping).toBe("repository");
});

it("asks when the grouping was changed back while another one was taken over", async () => {
  const [, two] = await regrouped();
  // The settings are saved, and then the app stops.
  two.meanwhile(() => two.failSaves((count) => count >= 3));
  await two.sync();
  two.failSaves(() => false);
  expect(two.saved().sidebarProjectGroupingMode).toBe("separate");
  await two.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "repository" });
  await two.open();
  await two.start();
  expect(two.use().useSpaceEditing.getState().status).toBe("grouping");
  expect(two.saved().sidebarProjectGroupingMode).toBe("repository");
});

it("keeps a grouping he changes back while something else waits for a choice", async () => {
  const [one, two] = await pair();
  for (const [each, pin] of [
    [one, "host:one"],
    [two, "host:two"],
  ] as const) {
    await each.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "separate" });
    each.use().superpinThread(pin);
  }
  await one.sync();
  await one.pick("mine");
  expect(await two.sync()).toBe("choose");
  await two.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "repository" });
  expect(await two.pick("mine")).toBe("grouping");
  expect(two.saved().sidebarProjectGroupingMode).toBe("repository");
});

it("takes a choice about the grouping while a rename still goes out, and closes a settled one", async () => {
  const [one] = await pair();
  const app = one.use();
  await app.persistClientSettingsPatch({ sidebarProjectGroupingMode: "separate" });
  expect(await one.sync()).toBe("grouping");
  rename(one, "Garden", "Orchard");
  expect(await one.pick("mine")).toBe("shared");
  expect((await served()).content).toMatchObject({ projectGrouping: "separate" });
  expect((await served()).content.spaces[1].name).toBe("Orchard");

  await app.persistClientSettingsPatch({ sidebarProjectGroupingMode: "repository" });
  expect(await one.sync()).toBe("grouping");
  await app.persistClientSettingsPatch({ sidebarProjectGroupingMode: "separate" });
  await vi.advanceTimersByTimeAsync(600);
  await vi.waitFor(() => expect(app.useSpaceEditing.getState().question).toBeNull());
});

it("closes the question once the choice is written down, also when the copy can't be saved", async () => {
  const [one, two] = await pair();
  rename(one, "Garden", "Orchard");
  await one.sync();
  rename(two, "Garden", "Meadow");
  expect(await two.sync()).toBe("choose");
  two.failSaves((count) => count >= 1);
  expect(await two.pick("theirs")).toBe("unfinished");
  expect(two.use().useSpaceEditing.getState().question).toBeNull();
  two.failSaves(() => false);
  expect(await two.sync()).toBe("shared");
  expect(two.names()).toEqual(["Studio", "Orchard"]);

  await two.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "separate" });
  expect(await two.sync()).toBe("grouping");
  // The settings are saved, and the record isn't.
  two.failSaves((count) => count >= 1);
  expect(await two.pick("theirs")).toBe("storage");
  expect(two.saved().sidebarProjectGroupingMode).toBe("repository");
  expect(two.use().useSpaceEditing.getState().question).toBeNull();
});

it("refuses edits while editing is turned on or off", async () => {
  const [one] = await pair();
  one.whileSwitching(() => rename(one, "Garden", "Orchard"));
  await one.use().stopSpaceEditing();
  expect(one.names()).toEqual(["Studio", "Garden"]);
  rename(one, "Garden", "Meadow");
  expect(one.names()).toEqual(["Studio", "Meadow"]);

  // Without a Space it takes over the shared copy, but no grouping he changes after that began.
  const three = newDevice();
  await three.open();
  three.meanwhile(() =>
    three.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "separate" }),
  );
  three.whileSwitching(() => three.use().useSidebarSpacesStore.getState().addSpace("Own", []));
  expect(await three.join()).toBe("grouping");
  expect(three.names()).toEqual(["Studio", "Garden"]);
  expect(three.saved().sidebarProjectGroupingMode).toBe("separate");
});

it("is off with or without its token, and never on without it", async () => {
  const [one] = await pair();
  one.failSaves((count) => count === 0);
  await one.use().stopSpaceEditing();
  one.failSaves(() => false);
  expect(one.use().useSpaceEditing.getState().on).toBe(true);
  expect(await one.sync()).toBe("shared");

  // Read here and checked below, because the app catches whatever is thrown in between.
  let wasOn = true;
  one.whileSwitching(() => {
    wasOn = one.use().readEditing();
    throw new Error("The database is locked");
  });
  await one.use().stopSpaceEditing();
  expect(wasOn).toBe(false);
  expect(one.use().useSpaceEditing.getState()).toMatchObject({ on: false, status: "tokenLeft" });
});

it("stops when a document it saw while turning on is gone right after", async () => {
  await pair();
  const three = newDevice();
  await three.open();
  three.use().useSidebarSpacesStore.getState().addSpace("Own", []);
  const file = NodePath.join(directory, "spaces.json");
  three.whileSwitching(() => NodeFS.rmSync(file));
  expect(await three.join()).toBe("damaged");
  expect(NodeFS.existsSync(file)).toBe(false);
});

it("sends nothing without required versions, a write token, or a document that was shared", async () => {
  const [one, two] = await pair();
  const required = NodePath.join(directory, "spaces.versions-required");
  NodeFS.rmSync(required);
  rename(one, "Garden", "Orchard");
  expect(await one.sync()).toBe("unversioned");
  NodeFS.writeFileSync(required, "");
  NodeFS.rmSync(NodePath.join(directory, "spaces.json"));
  expect(await one.sync()).toBe("damaged");
  expect((await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(
    404,
  );
  // With a change still here it stays on, and says so.
  await one.use().stopSpaceEditing();
  expect(one.use().useSpaceEditing.getState()).toMatchObject({ on: true });
  expect(one.use().useSpaceEditing.getState().left).toContain("haven’t been sent");

  await two.use().stopSpaceEditing();
  expect(two.use().useSpaceEditing.getState().on).toBe(false);
  await two.use().startSpaceEditing({ endpoint, token: readToken });
  expect(two.use().useSpaceEditing.getState()).toMatchObject({ on: false, status: "readOnly" });
});

it("takes a new token while a change waits to go out", async () => {
  const [one] = await pair();
  one.breakToken();
  rename(one, "Garden", "Orchard");
  expect(await one.sync()).toBe("rejected");
  await one.use().replaceSpaceToken(token);
  expect(await one.sync()).toBe("shared");
  expect((await served()).content.spaces.map(nameOf)).toEqual(["Studio", "Orchard"]);
});

/** One device kept the other's Meadow. Its own Orchard is put aside. */
async function putAside(): Promise<[Device, Device]> {
  const [one, two] = await pair();
  rename(one, "Garden", "Orchard");
  one.use().superpinThread("host:one");
  rename(two, "Garden", "Meadow");
  two.use().superpinThread("host:two");
  await two.sync();
  expect(await one.sync()).toBe("choose");
  expect(await one.pick("theirs")).toBe("shared");
  return [one, two];
}

it("doesn't offer a copy that is the same as what he has", async () => {
  const [one, two] = await putAside();
  expect(one.use().useSpaceEditing.getState().aside).not.toBeNull();
  rename(two, "Meadow", "Orchard");
  two.use().removeSuperpin("host:two");
  two.use().superpinThread("host:one");
  await two.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "separate" });
  await two.sync();
  await two.pick("mine");
  expect(await one.sync()).toBe("shared");
  expect(one.use().useSpaceEditing.getState().aside).toBeNull();
});

it("puts nothing back over a change he hasn't seen", async () => {
  const [one, two] = await putAside();
  rename(two, "Studio", "Atelier");
  await two.sync();
  // He clicks while the round that brings Atelier is still running.
  let restored: Promise<unknown> | undefined;
  one.meanwhile(() => {
    restored = one.putBack();
  });
  await one.sync();
  await restored;
  expect(one.names()).toEqual(["Atelier", "Meadow"]);

  // Nor over a change of his own that hasn't gone out.
  rename(one, "Meadow", "Forest");
  await one.putBack();
  expect(one.names()).toEqual(["Atelier", "Forest"]);

  // He has seen all of it now.
  expect(await one.putBack()).toBe("shared");
  expect(one.names()).toEqual(["Studio", "Orchard"]);
});

it("never sends half of a copy that is put back, wherever the app stops", async () => {
  for (let saves = 0, interrupted = true; interrupted; saves++) {
    const [one] = await putAside();
    const before = await served();
    one.failSaves((count) => count >= saves);
    await one.putBack();
    interrupted = one.hasFailed();
    await one.open();
    await one.start();
    // Either nothing of it happened, or all of it.
    if (one.names().includes("Meadow")) {
      expect(await served()).toEqual(before);
      await one.putBack();
    }
    expect(one.names()).toEqual(["Studio", "Orchard"]);
    const { content } = await served();
    expect(content.spaces.map(nameOf)).toEqual(["Studio", "Orchard"]);
    expect((await served("superpins")).content.threadKeys).toEqual(["host:one"]);
    await startService();
  }
});

it("says that an edit isn't saved, also without the service", async () => {
  const [one] = await pair();
  one.network("offline");
  one.failSaves((count) => count === 0);
  rename(one, "Garden", "Orchard");
  expect(await one.sync()).toBe("unsaved");
  // Changing it once more saves all of it.
  rename(one, "Orchard", "Vineyard");
  expect(await one.sync()).toBe("unavailable");
  await one.open();
  expect(one.names()).toEqual(["Studio", "Vineyard"]);
});

it("needs a Space here or on the service", async () => {
  const one = newDevice();
  await one.open();
  one.use().useSidebarSpacesStore.getState().setThreadHidden("host:hidden", true);
  expect(await one.join()).toBe("empty");
  expect(one.use().useSpaceEditing.getState().on).toBe(false);
});

it("takes over all of the shared copy on a device without Spaces", async () => {
  const [, two] = await regrouped();
  two.use().superpinThread("host:shared");
  await two.sync();
  const three = newDevice();
  await three.open();
  three.use().superpinThread("host:own");
  three.use().useSidebarSpacesStore.getState().setThreadHidden("host:hidden", true);
  expect(await three.join()).toBe("shared");
  expect(three.names()).toEqual(["Studio", "Garden"]);
  expect(three.use().useSuperpins.getState().keys).toEqual(["host:shared"]);
  expect(three.use().useSidebarSpacesStore.getState().hiddenThreadKeys).toEqual([]);
  expect(three.saved().sidebarProjectGroupingMode).toBe("separate");
});

it("starts over with a saved takeover that can't be read back exactly", async () => {
  const [one, two] = await pair();
  rename(one, "Garden", "Orchard");
  await one.sync();
  two.failSaves((count) => count >= 2);
  expect(await two.sync()).toBe("unfinished");
  const { EDIT_SPACES_STORAGE_KEY, readEditingRecord } = two.use();
  const record = readEditingRecord()!;
  const trip = { id: "t", name: "Trip", projectKeys: [null], temporary: true };
  const takeover = { ...record.takeover, own: { temporary: [trip], selection: null } };
  await two.open();
  window.localStorage.setItem(EDIT_SPACES_STORAGE_KEY, JSON.stringify({ ...record, takeover }));
  await two.open();
  await two.start();
  expect(two.use().useSpaceEditing.getState().status).toBe("storage");
  await two.use().stopSpaceEditing();
  expect(two.use().useSpaceEditing.getState().on).toBe(false);
});

it("stays on while a choice is open", async () => {
  const [one, two] = await pair();
  rename(one, "Garden", "Orchard");
  await one.sync();
  rename(two, "Garden", "Meadow");
  expect(await two.sync()).toBe("choose");
  await two.use().stopSpaceEditing();
  expect(two.use().useSpaceEditing.getState().on).toBe(true);
});

it("publishes, follows or edits, never two of them on one device", async () => {
  const [one, two] = await pair();
  const storage = () => window.localStorage;
  await one.use().configureSpacePublisher({ endpoint, token });
  await one.use().configureSpaceFollower({ endpoint, token: readToken });
  expect(storage().getItem(one.use().SPACE_PUBLISHER_STORAGE_KEY)).toBeNull();
  expect(one.use().useSpaceFollow.getState().following).toBe(false);

  await two.use().stopSpaceEditing();
  await two.use().configureSpaceFollower({ endpoint, token: readToken });
  expect(two.use().useSpaceFollow.getState().following).toBe(true);
  await two.use().startSpaceEditing({ endpoint, token });
  expect(two.use().useSpaceEditing.getState().on).toBe(false);
  expect(two.use().readFollowing()).not.toBeNull();
});

const nameOf = (space: SpaceSnapshot["spaces"][number]) => space.name;
