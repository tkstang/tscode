// oxlint-disable effecttsgo/node-builtin-import -- the real sync service keeps its files on disk
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { subgroupIsEmpty } from "@tscode/shared/mobile-spaces/groupLinks";
import { createSpaceSync, type DocumentRequest } from "@tscode/shared/mobile-spaces/spaceSync";
import type { SpaceSnapshot } from "@tscode/shared/mobile-spaces/snapshot";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { randomUUID } from "~/lib/utils";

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
async function pair(one = newDevice()): Promise<[Device, Device]> {
  const two = newDevice();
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

it("refuses edits while following or editing is being turned on", async () => {
  const [one] = await pair();
  // Off can't be saved, so it stays on, with its token.
  one.failSaves((count) => count === 0);
  await one.use().stopSpaceEditing();
  one.failSaves(() => false);
  expect(await one.sync()).toBe("shared");
  await one.use().stopSpaceEditing();
  one.meanwhile(() => rename(one, "Garden", "Orchard"));
  expect(await one.use().followSpaces()).toBeNull();
  expect(one.names()).toEqual(["Studio", "Garden"]);
  await one.use().stopFollowing();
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

const mode = (device: Device) => {
  const app = device.use();
  const { following } = app.useSpaceFollow.getState();
  return app.useSpaceEditing.getState().on ? "edit" : following ? "follow" : "off";
};
const savedToken = async (device: Device) => (await device.use().readPublisherProfile())?.token;

it("switches between Off, Follow and Edit with one saved token", async () => {
  const [one, two] = await pair();
  await two.use().stopSpaceEditing();
  expect(mode(two)).toBe("off");
  expect(await two.use().followSpaces()).toBeNull();
  expect(mode(two)).toBe("follow");
  rename(one, "Garden", "Orchard");
  await one.sync();
  // Following is behind by a change, and that is no reason to ask anything.
  expect(await two.use().startSpaceEditing()).toBeNull();
  expect(await two.sync()).toBe("shared");
  expect(two.names()).toEqual(["Studio", "Orchard"]);
  rename(two, "Orchard", "Meadow");
  // All of it has to be sent before it only follows.
  expect(await two.use().followSpaces()).toBeNull();
  expect(mode(two)).toBe("edit");
  expect(two.use().useSpaceEditing.getState().left).toContain("haven’t been sent");
  await two.sync();
  expect(await two.use().followSpaces()).toBeNull();
  expect(mode(two)).toBe("follow");
  await two.use().stopFollowing();
  expect(await savedToken(two)).toBe(token);
  expect(two.names()).toEqual(["Studio", "Meadow"]);
});

it("goes on as before when a switch doesn't work", async () => {
  const [one, two] = await pair();
  const three = newDevice();
  await three.open();
  expect(await three.use().followSpaces({ endpoint, token: readToken })).toBeNull();
  await three.use().refreshFollowedSpaces();
  expect(await three.use().startSpaceEditing()).toBe("readOnly");
  expect(await three.use().startSpaceEditing({ endpoint, token: "c".repeat(64) })).toBe("rejected");
  expect(mode(three)).toBe("follow");
  expect(await savedToken(three)).toBe(readToken);
  rename(one, "Garden", "Orchard");
  await one.sync();
  await three.use().refreshFollowedSpaces();
  expect(three.names()).toEqual(["Studio", "Orchard"]);
  // The write token is all that was missing.
  expect(await three.use().startSpaceEditing({ endpoint, token })).toBeNull();
  expect(mode(three)).toBe("edit");
  expect(await three.sync()).toBe("shared");

  await two.sync();
  two.network("offline");
  expect(await two.use().followSpaces()).toBe("unavailable");
  two.network("ok");
  // Only the first save works. Until Off is saved too, it edits.
  two.failSaves((count) => count > 0);
  expect(await two.use().followSpaces()).toBe("storage");
  two.failSaves(() => false);
  await two.open();
  await two.start();
  expect(mode(two)).toBe("edit");
  expect(two.use().useSpaceEditing.getState().status).toBe("shared");
});

it("only edits when a switch from following was cut short, and is off afterwards", async () => {
  const [, two] = await pair();
  window.localStorage.setItem(two.use().FOLLOW_SPACES_STORAGE_KEY, "cut short");
  await two.open();
  await two.start();
  expect(mode(two)).toBe("edit");
  expect(two.use().useSpaceFollow.getState().following).toBe(false);
  await two.use().stopSpaceEditing();
  await two.open();
  await two.start();
  expect(mode(two)).toBe("off");
});

it("comes up as Off after publishing, with its token and what was never sent", async () => {
  await pair();
  const three = newDevice();
  await three.open();
  three.use().useSidebarSpacesStore.getState().addSpace("Unsent", []);
  await three.use().savePublisherProfile(endpoint, token);
  const old = ["", "-superpins", "-groups"].map((key) => `t3code:custom:space-publisher${key}:v1`);
  for (const key of old) window.localStorage.setItem(key, "pending");
  await three.open();
  three.use().forgetPublishing();
  for (const key of old) expect(window.localStorage.getItem(key)).toBeNull();
  expect(mode(three)).toBe("off");
  expect(await savedToken(three)).toBe(token);
  expect(three.names()).toEqual(["Unsent"]);

  expect(await three.use().startSpaceEditing()).toBeNull();
  expect(await three.sync()).toBe("choose");
  // Nobody can tell here that another device changed anything.
  const { question } = three.use().useSpaceEditing.getState();
  expect(three.use().describeQuestion(question!).title).toContain("differ from the shared ones");
  expect(await three.pick("mine")).toBe("shared");
  expect((await served()).content.spaces.map(nameOf)).toEqual(["Unsent"]);
});

it("asks before following replaces what the service doesn't have", async () => {
  const [one, two] = await pair();
  await two.use().stopSpaceEditing();
  rename(two, "Garden", "Meadow");
  const asked = await two.use().followSpaces();
  if (!asked || typeof asked === "string") throw new Error("Not asked");
  expect(two.use().describeReplacement(asked).text).toContain("Meadow");
  expect(mode(two)).toBe("off");
  // A yes counts for what he saw.
  rename(two, "Studio", "Atelier");
  expect(await two.use().followSpaces(undefined, asked)).toMatchObject({ mine: {} });
  expect(two.names()).toEqual(["Atelier", "Meadow"]);
  await two.use().persistClientSettingsPatch({ sidebarProjectGroupingMode: "separate" });
  const again = await two.use().followSpaces();
  if (!again || typeof again === "string") throw new Error("Not asked");
  expect(two.use().describeReplacement(again).text).toContain("Project grouping");
  expect(await two.use().followSpaces(undefined, again)).toBeNull();
  await two.use().refreshFollowedSpaces();
  expect(two.names()).toEqual(one.names());
});

it("counts having deleted the last Space as a copy of its own", async () => {
  const [, two] = await pair();
  const app = two.use();
  await app.stopSpaceEditing();
  for (const name of two.names()) app.useSidebarSpacesStore.getState().removeSpace(two.idOf(name));
  expect(await app.followSpaces()).toMatchObject({ mine: {} });
  expect(await app.startSpaceEditing()).toBeNull();
  expect(await two.sync()).toBe("choose");
  expect(two.names()).toEqual([]);
  expect(await two.pick("mine")).toBe("shared");
  expect((await served()).content.spaces).toEqual([]);
});

it("names what the service doesn't have yet, and saves a token only after his yes", async () => {
  const [, two] = await pair();
  const app = two.use();
  const entered = { endpoint, token: readToken };
  rename(two, "Garden", "Meadow");
  expect(await app.followSpaces(entered)).toBeNull();
  expect(mode(two)).toBe("edit");
  expect(await savedToken(two)).toBe(token);
  expect(await two.sync()).toBe("shared");

  await app.stopSpaceEditing();
  app.superpinThread("host:mine");
  const asked = await app.followSpaces(entered);
  if (!asked || typeof asked === "string") throw new Error("Not asked");
  expect(app.describeReplacement(asked).text).toContain("superpins");
  expect(await savedToken(two)).toBe(token);
  expect(await app.followSpaces(entered, asked)).toBeNull();
  expect(mode(two)).toBe("follow");
  expect(await savedToken(two)).toBe(readToken);
});

it("forgets the token only when nothing is left to send or choose", async () => {
  const [one, two] = await pair();
  rename(one, "Garden", "Orchard");
  await one.sync();
  rename(two, "Garden", "Meadow");
  expect(await two.sync()).toBe("choose");
  const { question } = two.use().useSpaceEditing.getState();
  expect(two.use().describeQuestion(question!).title).toContain("also changed on another device");
  await two.use().forgetSpaceToken();
  expect(mode(two)).toBe("edit");
  expect(await savedToken(two)).toBe(token);

  await two.pick("theirs");
  two.whileSwitching(() => {
    throw new Error("The database is locked");
  });
  expect(await two.use().forgetSpaceToken()).toContain("couldn’t be removed");
  expect(mode(two)).toBe("off");
  expect(await savedToken(two)).toBe(token);
  expect(await two.use().forgetSpaceToken()).toBeNull();
  expect(mode(two)).toBe("off");
  expect(await savedToken(two)).toBeUndefined();
  expect(two.names()).toEqual(["Studio", "Orchard"]);

  // Asked for while a switch is still under way, it waits and then finds something to send.
  await one.use().stopSpaceEditing();
  rename(one, "Orchard", "Forest");
  let forgetting: Promise<unknown> | undefined;
  one.meanwhile(() => {
    forgetting = one.use().forgetSpaceToken();
  });
  await one.use().startSpaceEditing();
  await forgetting;
  expect(mode(one)).toBe("edit");
  expect(await savedToken(one)).toBe(token);
});

it("changes the token only to one that works", async () => {
  const [one] = await pair();
  expect(await one.use().changeSpaceToken({ endpoint, token: readToken })).toContain("read token");
  expect(await savedToken(one)).toBe(token);
  // Nothing has stopped, so nothing may say so.
  expect(one.use().useSpaceEditing.getState().status).toBe("shared");
  await one.sync();
  await one.use().stopSpaceEditing();
  expect(await one.use().changeSpaceToken({ endpoint, token: "wrong" })).toContain("refused");
  expect(await savedToken(one)).toBe(token);
  expect(await one.use().changeSpaceToken({ endpoint, token: readToken })).toBeNull();
  expect(await savedToken(one)).toBe(readToken);
});

const nameOf = (space: SpaceSnapshot["spaces"][number]) => space.name;

const direct = globalThis.fetch;
async function phone(request: DocumentRequest = direct, bearer = token) {
  const sync = createSpaceSync({
    request,
    readSettings: async () => null,
    writeSettings: async () => {},
    readCache: () => null,
    writeCache: () => {},
    newCacheId: randomUUID,
  });
  expect(await sync.configure(endpoint, bearer)).toBeNull();
  return sync;
}

it("takes a phone edit without asking, including the group returned to its previous Space", async () => {
  const [mac] = await pair();
  const store = mac.use().useSidebarSpacesStore;
  const studio = mac.idOf("Studio");
  const garden = mac.idOf("Garden");
  store.getState().toggleMember(studio, "groupIds", "tools");
  store.getState().takeGroups(garden, [{ groupId: "tools", projectRefs: ["host:project"] }]);
  expect(await mac.sync()).toBe("shared");
  const mobile = await phone();
  expect(
    await mobile.setMembership(garden, { field: "groupIds", key: "tools" }, "remove"),
  ).toBeNull();
  const after = await served();
  expect(after.content.spaces[0].groupIds).toEqual(["tools"]);
  expect(after.content.spaces[1].groupIds).toBeUndefined();
  expect(after.content.spaces[1].takes).toBeUndefined();
  expect(await mac.sync()).toBe("shared");
  expect(store.getState().spaces).toEqual(after.content.spaces);
  expect(mac.use().useSpaceEditing.getState().question).toBeNull();
  expect((await served()).version).toBe(after.version);
});

it("keeps both writers' changes and never recreates a Space removed during a phone edit", async () => {
  const [mac] = await pair();
  const id = mac.idOf("Garden");
  const first = await phone();
  const project = { field: "projectKeys", key: "tool" } as const;
  const thread = { field: "threadKeys", key: "host:one" } as const;
  let meanwhile = async () => {
    expect(await first.setMembership(id, project, "add")).toBeNull();
  };
  const second = await phone(async (url, options) => {
    if (options.method === "PUT") {
      const run = meanwhile;
      meanwhile = async () => {};
      await run();
    }
    return direct(url, options);
  });
  expect(await second.setMembership(id, thread, "add")).toBeNull();
  const after = await served();
  expect(after.content.spaces[1]).toMatchObject({
    projectKeys: ["garden", "tool"],
    threadKeys: ["host:one"],
  });
  expect(await first.setMembership(id, { ...thread, key: "elsewhere:one" }, "add")).toBeNull();
  expect((await served()).version).toBe(after.version);
  meanwhile = async () => {
    expect(await mac.sync()).toBe("shared");
    mac.use().useSidebarSpacesStore.getState().removeSpace(id);
    expect(await mac.sync()).toBe("shared");
  };
  expect(await second.setMembership(id, thread, "remove")).toBe("gone");
  expect((await served()).content.spaces).toHaveLength(1);
});

it("checks a lost phone answer once without resending or undoing a later edit", async () => {
  const [mac] = await pair();
  const id = mac.idOf("Garden");
  const thread = { field: "threadKeys", key: "host:one" } as const;
  const other = await phone();
  let writes = 0;
  const mobile = await phone(async (url, options) => {
    if (options.method !== "PUT") return direct(url, options);
    writes++;
    if (writes === 1) throw new TypeError("lost before delivery");
    expect((await direct(url, options)).status).toBe(204);
    if (writes === 3) expect(await other.setMembership(id, thread, "add")).toBeNull();
    throw new TypeError("lost answer");
  });
  expect(await mobile.setMembership(id, thread, "add")).toBe("unconfirmed");
  expect(writes).toBe(1);
  expect(await mobile.setMembership(id, thread, "add")).toBeNull();
  expect(writes).toBe(2);
  expect(await mobile.setMembership(id, thread, "remove")).toBe("unconfirmed");
  expect(writes).toBe(3);
  expect((await served()).content.spaces[1].threadKeys).toEqual(["host:one"]);
});

it("detects a read token both on setup and if write access is lost during a change", async () => {
  const [mac] = await pair();
  const reader = await phone(direct, readToken);
  expect(reader.getSnapshot().canWrite).toBe(false);
  const mobile = await phone(async (url, options) => {
    if (options.method !== "PUT") return direct(url, options);
    const headers = new Headers(options.headers);
    headers.set("Authorization", "Bearer " + readToken);
    const response = await direct(url, { ...options, headers });
    expect(response.status).toBe(401);
    return response;
  });
  const before = await served();
  expect(
    await mobile.setMembership(mac.idOf("Garden"), { field: "projectKeys", key: "tool" }, "add"),
  ).toBe("read-only");
  expect(mobile.getSnapshot().canWrite).toBe(false);
  expect(await served()).toEqual(before);
});

it("takes racing phone edits across all three documents after lost replies, without a clash or a rewrite", async () => {
  const [mac] = await pair();
  const store = mac.use().useSidebarSpacesStore;
  const studio = mac.idOf("Studio");
  store.getState().toggleMember(studio, "groupIds", "outer");
  expect(await mac.sync()).toBe("shared");
  const first = await phone();
  const reader = await phone(direct, readToken);
  const live = () => new Set(["outer", "inner", "other", "second"]);
  type Phone = Awaited<ReturnType<typeof phone>>;
  type Edit = (sync: Phone) => ReturnType<Phone["setMembership"]>;
  async function race(edit: Edit, competing: Edit) {
    expect(await edit(reader)).toBe("read-only");
    const requests: string[] = [];
    const mobile = await phone(async (url, options) => {
      requests.push(options.method!);
      if (options.method !== "PUT") return direct(url, options);
      if (requests.length === 2) expect(await competing(first)).toBeNull();
      const response = await direct(url, options);
      if (response.status === 204) throw new Error("Lost answer");
      return response;
    });
    requests.length = 0;
    expect(await edit(mobile)).toBeNull();
    expect(requests).toEqual(["GET", "PUT", "GET", "PUT", "GET"]);
    expect(await mac.sync()).toBe("shared");
    expect(mac.use().useSpaceEditing.getState().question).toBeNull();
  }
  await race(
    (sync) =>
      sync.createSpace("Topic", { field: "groupIds", key: "outer" }, [
        { groupId: "outer", projectRefs: ["h:p"] },
      ]),
    (sync) => sync.createSpace("Topic", { field: "threadKeys", key: "h:t" }),
  );
  expect(mac.names()).toEqual(["Studio", "Garden", "Topic", "Topic 2"]);
  expect(store.getState().spaces[0]?.groupIds).toBeUndefined();
  expect(store.getState().spaces[3]?.takes).toEqual([
    { groupId: "outer", projectRefs: ["h:p"], from: [studio] },
  ]);
  await race(
    (sync) => sync.setHidden("hiddenProjectKeys", ["h:p", "h:q"], true),
    (sync) => sync.setHidden("hiddenThreadKeys", ["h:t"], true),
  );
  expect(store.getState().hiddenProjectKeys).toEqual(["h:p", "h:q"]);
  expect(store.getState().hiddenThreadKeys).toEqual(["h:t"]);
  await race(
    (sync) => sync.setSuperpins(["h:b"], true),
    (sync) => sync.setSuperpins(["h:a"], true),
  );
  expect(mac.use().useSuperpins.getState().keys).toEqual(["h:a", "h:b"]);
  await race(
    (sync) => sync.setGroupLink("inner", "outer", {}, live),
    (sync) => sync.setGroupLink("other", "second", {}, live),
  );
  expect(mac.use().useGroupNestingStore.getState().links).toEqual({
    inner: "outer",
    other: "second",
  });
  expect(await first.setGroupLink("outer", "second", {}, live)).toBe("conflict");
  expect(await first.setGroupLink("inner", "other", { inner: "outer" }, live)).toBe("conflict");
  expect(await first.setGroupLink("inner", null, { inner: "second" }, live)).toBe("conflict");
  // The phone hasn't loaded the other writer's child yet. Its new link must survive.
  expect(await first.setGroupLink("outer", "second", {}, () => new Set(["outer", "second"]))).toBe(
    "conflict",
  );
  await race(
    (sync) => sync.listSubgroup("inner", "outer"),
    (sync) => sync.setHidden("hiddenThreadKeys", ["h:t"], false),
  );
  expect(store.getState().spaces[3]?.groupIds).toEqual(["outer", "inner"]);
  const versions = async () => Promise.all([served(), served("groups"), served("superpins")]);
  const before = await versions();
  await mac.open();
  await mac.start();
  expect(await mac.sync()).toBe("shared");
  expect(await versions()).toEqual(before);
});

it("keeps a subgroup and its Spaces until all moves are accounted for, even if a member arrives during cleanup", async () => {
  const [mac] = await pair();
  const id = mac.idOf("Studio");
  const live = () => new Set(["outer"]);
  let joined = false;
  let joinOnRead = false;
  const mobile = await phone(async (url, options) => {
    if (joinOnRead && url.endsWith("/groups") && options.method === "GET") joined = true;
    return direct(url, options);
  });
  expect(await mobile.setMembership(id, { field: "groupIds", key: "outer" }, "add")).toBeNull();
  expect(await mobile.setGroupLink("inner", "outer", {}, live)).toBeNull();
  expect(await mobile.listSubgroup("inner", "outer")).toBeNull();
  const cleanup = (unknown: boolean) =>
    mobile.removeSubgroup("inner", "outer", [id], live, () =>
      subgroupIsEmpty("inner", unknown, [], joined ? [member] : []),
    );
  const member = {
    environmentId: EnvironmentId.make("host"),
    id: ThreadId.make("a"),
    group: threadGroup("inner"),
  };
  const before = [await served(), await served("groups")];
  expect(await cleanup(true)).toBe("in-use");
  expect([await served(), await served("groups")]).toEqual(before);
  joinOnRead = true;
  expect(await cleanup(false)).toBe("in-use");
  expect((await served()).content.spaces[0].groupIds).toEqual(["outer", "inner"]);
  expect((await served("groups")).content.outer).toEqual({ inner: "outer" });
  expect(await mac.sync()).toBe("shared");
  expect(mac.use().useSpaceEditing.getState().question).toBeNull();
  joinOnRead = false;
  joined = false;
  expect(await cleanup(false)).toBeNull();
  expect((await served()).content.spaces[0].groupIds).toEqual(["outer"]);
  expect((await served("groups")).content.outer).toEqual({});
});

it("gives Unpin only its own removals after a version race and a lost reply", async () => {
  const [mac] = await pair();
  const other = await phone();
  expect(await other.setSuperpins(["h:a", "h:b", "h:c", "h:d"], true)).toBeNull();
  let raced = false;
  const mobile = await phone(async (url, options) => {
    if (options.method !== "PUT") return direct(url, options);
    if (!raced) {
      raced = true;
      await other.removeSuperpins(["h:a"]);
    }
    const response = await direct(url, options);
    if (response.status === 204) throw new Error("Lost answer");
    return response;
  });
  const pins = await mobile.removeSuperpins(["h:c", "h:a", "h:b"]);
  expect(pins).toEqual({ error: null, before: ["h:b", "h:c", "h:d"], removed: ["h:b", "h:c"] });
  expect(await mobile.setSuperpins(pins.removed, true, pins.before)).toBeNull();
  expect((await served("superpins")).content.threadKeys).toEqual(["h:b", "h:c", "h:d"]);
  const lost = await phone(async (url, options) => {
    if (options.method !== "PUT") return direct(url, options);
    await other.removeSuperpins(["h:c"]);
    throw new Error("Lost before delivery");
  });
  expect((await lost.removeSuperpins(["h:c"])).removed).toEqual([]);
  expect((await mobile.removeSuperpins(["h:c"])).removed).toEqual([]);
  expect(await mac.sync()).toBe("shared");
  expect(mac.use().useSuperpins.getState().keys).toEqual(["h:b", "h:d"]);
  expect(mac.use().useSpaceEditing.getState().question).toBeNull();
});

const oldNestsKey = "t3code:custom:thread-nesting:v1";
const shownNests = (device: Device) => {
  const { placed, detached } = device.use().useThreadNestingStore.getState();
  return { placed, detached: [...detached].sort() };
};

it("keeps each child through late and forgotten writes, restarts, a Spaces clash and rollbacks", async () => {
  const options = { olderService: false };
  const [one, two] = await pair(newDevice(options));
  const both = async (detached: string[], placed: Record<string, string> = {}) => {
    await one.sync();
    await two.sync();
    await one.sync();
    for (const mac of [one, two])
      expect(shownNests(mac)).toEqual({ placed, detached: [...detached].sort() });
  };

  one.network("late");
  one.use().setThreadDetached("h:first", true);
  await one.sync();
  one.use().setThreadDetached("h:second", true);
  two.use().setThreadDetached("h:other", true);
  await two.sync();
  expect(await one.deliverLate()).toEqual([412]);
  one.network("ok");
  await both(["h:first", "h:second", "h:other"]);

  one.network("lost");
  one.use().setThreadDetached("h:lost", true);
  await one.sync();
  await two.sync();
  two.use().setThreadDetached("h:lost", false);
  await two.sync();
  NodeFS.writeFileSync(NodePath.join(directory, "spaces.nests.versions.json"), "[]");
  one.network("ok");
  await one.open();
  await one.start();
  await both(["h:first", "h:second", "h:other"]);

  // The delayed request now wins just after the second Mac reads. Its PUT must retry on 412.
  one.network("late");
  one.use().setThreadDetached("h:remote", true);
  await one.sync();
  one.network("ok");
  two.afterNestRead(() => one.deliverLate());
  two.use().setThreadDetached("h:local", true);
  await two.sync();
  expect(shownNests(two).detached).toContain("h:remote");
  expect((await served("nests")).content.entries["h:local"].choice).toBe("detached");
  rename(one, "Studio", "Office");
  one.use().setThreadDetached("h:remote2", true);
  await one.sync();
  rename(two, "Studio", "Piano");
  expect(await two.sync()).toBe("choose");
  two.use().setThreadDetached("h:local2", true);
  const all = ["h:first", "h:second", "h:other", "h:remote", "h:local", "h:remote2", "h:local2"];
  await both(all);
  await two.pick("mine");
  await two.use().pendingNestSync();
  await one.sync();

  one.network("lost");
  one.use().setThreadDetached("h:old", true);
  await one.sync();
  options.olderService = true;
  one.network("ok");
  one.use().superpinThread("h:new");
  expect(await one.sync()).toBe("shared");
  expect((await served("superpins")).content.threadKeys).toEqual(["h:new"]);
  await one.use().stopSpaceEditing();
  await two.sync();
  two.use().setThreadDetached("h:old", false);
  await two.sync();
  await one.join();
  options.olderService = false;
  await both(all);

  one.use().placeThreadUnder("h:A", "h:X");
  one.use().placeThreadUnder("h:B", "h:C");
  one.use().setThreadDetached("h:C", true);
  await one.sync();
  await two.sync();
  one.use().placeThreadUnder("h:A", "h:B");
  two.use().setThreadDetached("h:D", true);
  await two.sync();
  await one.sync();
  one.use().setThreadDetached("h:C", false, { "h:C": "h:A" });
  await both([...all, "h:D"], { "h:B": "h:C" });

  await one.use().stopSpaceEditing();
  NodeFS.unlinkSync(NodePath.join(directory, "spaces.nests.json"));
  await one.join();
  expect((await served("nests")).content.entries["h:lost"].choice).toBe("cleared");
  await both([...all, "h:D"], { "h:B": "h:C" });

  // Two windows, before either receives a storage event.
  const first = one.use();
  await one.open();
  first.setThreadDetached("h:one", true);
  one.use().setThreadDetached("h:two", true);
  await one.start();
  const together = [...all, "h:D", "h:one", "h:two"];
  await both(together, { "h:B": "h:C" });

  // Roll back to a writer that keeps only the last 500 and drops unknown fields.
  one.use();
  const placed = Object.fromEntries(Array.from({ length: 501 }, (_, i) => ["h:" + i, "h:parent"]));
  window.localStorage.setItem(oldNestsKey, JSON.stringify({ placed }));
  await one.open();
  await one.start();
  const old = JSON.parse(window.localStorage.getItem(oldNestsKey)!);
  const trimmed = Object.fromEntries(Object.entries(old.placed).slice(-499));
  window.localStorage.setItem(
    oldNestsKey,
    JSON.stringify({ placed: { ...trimmed, "h:new": "h:parent" }, detached: ["h:0"] }),
  );
  await one.open();
  await one.start();
  delete placed["h:0"];
  await both([...together, "h:0"], { ...placed, "h:B": "h:C", "h:new": "h:parent" });

  // The entries were saved but the mirror was interrupted.
  one.failSaves((i) => i === 1);
  one.use().setThreadDetached("h:new", true);
  await one.open();
  await one.start();
  await both([...together, "h:0", "h:new"], { ...placed, "h:B": "h:C" });
});

it("imports both Macs at zero, overlays Follow, and keeps each Mac's own choices for Off and Edit", async () => {
  const options = { olderService: true };
  const one = newDevice(),
    two = newDevice(options);
  for (const [device, parent] of [
    [one, "h:a"],
    [two, "h:b"],
  ] as const) {
    await device.open();
    window.localStorage.setItem(
      oldNestsKey,
      JSON.stringify({ placed: { "h:child": parent }, detached: [parent] }),
    );
    if (device === one) {
      vi.spyOn(window.localStorage, "setItem").mockImplementationOnce(() => {
        throw new Error("storage full");
      });
    }
    await device.open();
    expect(shownNests(device)).toEqual({ placed: { "h:child": parent }, detached: [parent] });
  }
  one.use().useSidebarSpacesStore.getState().addSpace("Studio", ["studio"]);
  await one.join();
  const app = two.use();
  const refresh = async () => {
    two.use();
    await app.refreshFollowedSpaces();
    await app.pendingNestSync();
  };
  expect(await app.followSpaces({ endpoint, token })).toBeNull();
  await refresh();
  expect(app.setThreadDetached("h:local", true)).toBe(true);
  options.olderService = false;
  await refresh();
  expect(shownNests(two)).toEqual(shownNests(one));
  two.use();
  expect(app.placeThreadUnder("h:z", "h:p")).toBe(false);
  options.olderService = true;
  await refresh();
  expect(app.setThreadDetached("h:local", true)).toBe(true);
  options.olderService = false;
  await refresh();
  expect(shownNests(two)).toEqual(shownNests(one));
  two.use();
  app.setNestingEnabled(false);
  await app.stopFollowing();
  expect(shownNests(two)).toEqual({ placed: { "h:child": "h:b" }, detached: ["h:b", "h:local"] });
  await two.join();
  await one.sync();
  const { entries } = (await served("nests")).content;
  expect(entries["h:child"].at).toBe(0);
  const parent = entries["h:a"].by > entries["h:b"].by ? "h:a" : "h:b";
  expect(shownNests(one)).toEqual({
    placed: { "h:child": parent },
    detached: ["h:a", "h:b", "h:local"],
  });
  expect(shownNests(two)).toEqual(shownNests(one));
  expect(one.use().useThreadNestingStore.getState().enabled).toBe(true);
});

it("flushes nests before publishing and checks that editing is still on after the flush", async () => {
  const [one] = await pair();
  const app = one.use();
  app.placeThreadUnder("h:x", "h:parent");
  await one.sync();
  const before = await served("nests");
  app.setThreadDetached("h:x", true);
  using flush = vi
    .spyOn(window.desktopBridge!, "flushLocalStorage")
    .mockImplementationOnce(async () => {
      // Another window turns editing off while the disk write finishes.
      window.localStorage.setItem(
        app.EDIT_SPACES_STORAGE_KEY,
        JSON.stringify({ ...app.readEditingRecord(), on: false }),
      );
    });
  await one.sync();
  expect(flush).toHaveBeenCalled();
  expect(await served("nests")).toEqual(before);
  flush.mockRejectedValueOnce(new Error("Disk unavailable"));
  await one.join();
  expect((await served("nests")).content.entries["h:x"].choice).toBe("detached");
});

it("sets damaged nest data aside and resumes editing with the shared choices", async () => {
  const [one, two] = await pair();
  one.use().setThreadDetached("h:shared", true);
  await one.sync();
  two.use();
  const key = "t3code:custom:thread-nests:v1";
  window.localStorage.setItem(key, "{");
  using writes = vi.spyOn(window.localStorage, "setItem");
  await two.open();
  await two.start();
  expect(writes).toHaveBeenCalledWith(expect.stringContaining(key + ":damaged:"), "{");
  expect(shownNests(two).detached).toEqual(["h:shared"]);
  window.localStorage.setItem(oldNestsKey, "[");
  await two.open();
  expect(shownNests(two).detached).toEqual(["h:shared"]);
  expect(two.use().placeThreadUnder("h:local", "h:parent")).toBe(true);
  await two.start();
  await one.sync();
  expect(shownNests(one)).toEqual({ placed: { "h:local": "h:parent" }, detached: ["h:shared"] });
});

it("reports each background nesting problem once, and each refused user edit", async () => {
  const device = newDevice();
  await device.open();
  const app = device.use();
  const { toastManager } = await import("../../ui/toast");
  using add = vi.spyOn(toastManager, "add");
  const entry = { choice: "detached", at: 1, by: "other" };
  const entries = Object.fromEntries(Array.from({ length: 2000 }, (_, i) => ["h:" + i, entry]));
  app.mergeStoredNests({ version: 1, entries });
  const tryTwice = (key: string, choice: string) => {
    for (let i = 0; i < 2; i++)
      app.mergeStoredNests({ version: 1, entries: { [key]: { ...entry, at: 2, choice } } });
    for (let i = 0; i < 2; i++)
      expect(app.setThreadDetached(key, choice === "detached")).toBe(false);
  };
  tryTwice("h:extra", "detached");
  device.failSaves(() => true);
  tryTwice("h:0", "cleared");
  expect(add.mock.calls.map(([notice]) => notice.id)).toEqual([
    ...Array(3).fill("thread-nests-full"),
    ...Array(3).fill("thread-nests-storage"),
  ]);
});

it("keeps icons through an older service, then merges automatically and overlays Follow only", async () => {
  const options = { withoutIcons: true };
  const one = newDevice(options),
    two = newDevice();
  const lemon = { kind: "emoji", emoji: "🍋", color: "lime" } as const;
  await one.open();
  one.use().useSidebarSpacesStore.getState().addSpace("Garden", ["garden"]);
  await one.join();
  expect(one.use().useThreadIcons.getState().localOnly).toBe(true);
  expect(one.use().setThreadIcon("e:tree", lemon)).toBe(true);
  await one.sync();
  await one.open();
  await one.start();
  expect(one.use().useThreadIcons.getState().document.entries["e:tree"]?.choice).toEqual(lemon);
  await two.open();
  await two.join();
  two.use().setThreadIcon("e:pot", lemon);
  await two.sync();
  expect((await served("thread-icons")).content.entries["e:tree"]).toBeUndefined();
  options.withoutIcons = false;
  await one.sync();
  expect(one.use().useThreadIcons.getState().localOnly).toBe(false);
  expect(Object.keys((await served("thread-icons")).content.entries).sort()).toEqual([
    "e:pot",
    "e:tree",
  ]);
  await two.sync();
  two
    .use()
    .noteThreadDeleted({ environmentId: EnvironmentId.make("e"), threadId: ThreadId.make("tree") });
  await two.sync();
  expect((await served("thread-icons")).content.entries["e:tree"].choice).toBeNull();
  await one.use().stopSpaceEditing();
  one.use().setThreadIcon("e:pot", null);
  expect(await one.use().followSpaces({ endpoint, token: readToken })).toBeNull();
  await one.use().refreshFollowedSpaces();
  await one.use().pendingNestSync();
  expect(one.use().useThreadIcons.getState().document.entries["e:pot"]?.choice).toEqual(lemon);
  expect(one.use().setThreadIcon("e:pot", null)).toBe(false);
  await one.use().stopFollowing();
  expect(one.use().useThreadIcons.getState().document.entries["e:pot"]?.choice).toBeNull();
});

it("sets damaged icon data aside and resumes editing with the shared choices", async () => {
  const [one, two] = await pair();
  const leaf = { kind: "emoji", emoji: "🍃", color: "green" } as const;
  one.use().setThreadIcon("e:herbs", leaf);
  await one.sync();
  two.use();
  const key = "t3code:custom:thread-icons:v1";
  window.localStorage.setItem(key, "{");
  using writes = vi.spyOn(window.localStorage, "setItem");
  await two.open();
  await two.start();
  expect(writes).toHaveBeenCalledWith(expect.stringContaining(key + ":damaged:"), "{");
  expect(two.use().useThreadIcons.getState().document.entries["e:herbs"]?.choice).toEqual(leaf);
  expect(two.use().setThreadIcon("e:salad", leaf)).toBe(true);
  await two.sync();
  expect((await served("thread-icons")).content.entries["e:salad"].choice).toEqual(leaf);
});

it("follows an empty snooze document without losing the local copy", async () => {
  const [mac] = await pair();
  const app = mac.use();
  await app.stopSpaceEditing();
  const id = mac.idOf("Garden");
  app.setSpaceSnooze(id, Date.parse("2099-05-01T09:00:00Z"), undefined);
  expect(await app.followSpaces({ endpoint, token: readToken })).toBeNull();
  await app.refreshFollowedSpaces();
  await app.pendingNestSync();
  expect(app.useNeedSnoozes.getState().active.has(id)).toBe(false);
  await app.stopFollowing();
  expect(app.useNeedSnoozes.getState().active.has(id)).toBe(true);
});

it("keeps Space snoozes local until supported and merges a Wake without overwriting another Space", async () => {
  const options = { olderService: true };
  const [one, two] = await pair(newDevice(options));
  const garden = one.idOf("Garden");
  const studio = two.idOf("Studio");
  const until = Date.parse("2099-05-01T09:00:00Z");
  expect(one.use().useNeedSnoozes.getState().localOnly).toBe(true);
  const before = one.use().setSpaceSnooze(garden, until, undefined);
  const key = "thread:host:seedlings";
  const choice = { holds: { "approval:start": until } };
  const first = one
    .use()
    .changeNeedSnoozes([{ key, choice, expected: undefined }])
    ?.get(key);
  await one.sync();
  two.use().setSpaceSnooze(studio, until, undefined);
  await two.sync();
  expect(two.use().useNeedSnoozes.getState().active.has(garden)).toBe(false);
  options.olderService = false;
  await one.sync();
  await two.sync();
  expect(two.use().useNeedSnoozes.getState().active.get(garden)).toBe(until);
  expect(two.use().useNeedSnoozes.getState().threads.get("host:seedlings")).toEqual(choice);
  vi.stubGlobal("document", { visibilityState: "hidden" });
  two.network("offline");
  two.use().setSpaceSnooze(garden, null, before);
  const awake = { holds: {}, awake: { through: before!.at, until } };
  two.use().changeNeedSnoozes([{ key, choice: awake, expected: first }]);
  await two.sync();
  expect((await served("need-snoozes")).content.entries["space:" + garden].choice).toBe(until);
  two.network("ok");
  vi.stubGlobal("document", { visibilityState: "visible" });
  two.focus();
  await two.use().pendingNestSync();
  await one.sync();
  expect([...one.use().useNeedSnoozes.getState().active.keys()]).toEqual([studio]);
  expect(one.use().setSpaceSnooze(garden, until, before)).toBeUndefined();
  expect(one.use().changeNeedSnoozes([{ key, choice: null, expected: first }])?.size).toBe(0);
  expect(one.use().useNeedSnoozes.getState().threads.get("host:seedlings")).toEqual(awake);
  expect((await served("need-snoozes")).content.entries["space:" + garden].choice).toBeNull();

  const app = one.use();
  await app.stopSpaceEditing();
  const shared = app.useNeedSnoozes.getState().document.entries["space:" + studio];
  app.setSpaceSnooze(studio, null, shared);
  expect(await app.followSpaces({ endpoint, token: readToken })).toBeNull();
  await app.refreshFollowedSpaces();
  await app.pendingNestSync();
  expect(app.useNeedSnoozes.getState().active.get(studio)).toBe(until);
  expect(app.setSpaceSnooze(studio, null, shared)).toBeUndefined();
  await app.stopFollowing();
  expect(app.useNeedSnoozes.getState().active.size).toBe(0);
});

it("wakes offline and clears a removed Space before its ID can be reused", async () => {
  const mac = newDevice();
  mac.network("offline");
  await mac.open();
  const app = mac.use();
  const spaces = app.useSidebarSpacesStore.getState();
  spaces.addSpace("Garden", ["garden"]);
  const id = mac.idOf("Garden");
  const now = Date.parse("2027-04-04T13:00:00Z");
  using clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const first = app.setSpaceSnooze(id, now + 1000, undefined);
  expect(app.useNeedSnoozes.getState().active.has(id)).toBe(true);
  clock.mockReturnValue(now + 1000);
  vi.advanceTimersByTime(1000);
  expect(app.useNeedSnoozes.getState().active.has(id)).toBe(false);
  app.setSpaceSnooze(id, now + 5000, first);
  spaces.removeSpace(id);
  expect(app.useNeedSnoozes.getState().document.entries["space:" + id]?.choice).toBeNull();
});
