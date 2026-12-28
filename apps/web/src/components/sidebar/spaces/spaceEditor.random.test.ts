// oxlint-disable effecttsgo/node-builtin-import -- the real sync service keeps its files on disk
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { parseGroupLinks } from "@tscode/shared/mobile-spaces/groupLinks";
import { parseSpaceSnapshot } from "@tscode/shared/mobile-spaces/snapshot";
import { describeDifference, type SpaceContents } from "@tscode/shared/mobile-spaces/spaceEditing";
import { parseSuperpins } from "@tscode/shared/mobile-spaces/superpins";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import {
  directory,
  fakeTimers,
  threadGroup,
  newDevice,
  served,
  startService,
  stopServices,
  type Device,
} from "./spaceEditor.testkit";

/**
 * Two devices that edit, go offline, lose answers, fail to save, stop and choose at random. Every edit
 * has to be in the result, or be changed later by someone who had it, or be part of a copy that was
 * offered in a choice. That is judged from what each device showed.
 */

beforeEach(() => {
  fakeTimers();
  vi.spyOn(console, "error").mockReturnValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  stopServices();
});

function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  return {
    chance: (odds: number) => next() < odds,
    pick: <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!,
  };
}

type Shown = ReadonlyMap<string, string>;
type Grouping = Pick<SpaceContents["spaces"], "projectGrouping" | "projectGroupingOverrides">;

/** What a person could see, one line per thing. "~" marks what only the final comparison looks at. */
function shown({ spaces, groups, superpins }: Partial<SpaceContents>): Map<string, string> {
  const seen = new Map<string, string>();
  for (const space of spaces?.spaces ?? []) {
    seen.set(`name:${space.id}`, space.name);
    seen.set(`color:${space.id}`, space.color ?? "");
    for (const field of ["projectKeys", "groupIds", "threadKeys"] as const) {
      for (const key of space[field] ?? []) seen.set(`${field}:${space.id}:${key}`, "listed");
    }
    seen.set(`~takes:${space.id}`, JSON.stringify(space.takes ?? []));
  }
  if (spaces) {
    seen.set("order", spaces.spaces.map(({ id }) => id).join());
    for (const rule of spaces.hiddenRules) seen.set(`rule:${rule.id}`, rule.pattern);
    for (const key of spaces.hiddenProjectKeys) seen.set(`hidden-project:${key}`, "hidden");
    for (const key of spaces.hiddenThreadKeys) seen.set(`hidden-thread:${key}`, "hidden");
    seen.set("automations", String(spaces.automationsSpaceEnabled));
    for (const [thing, value] of shownGrouping(spaces)) seen.set(thing, value);
  }
  for (const [inner, outer] of Object.entries(groups?.outer ?? {})) seen.set(`in:${inner}`, outer);
  for (const key of superpins?.threadKeys ?? []) seen.set(`superpin:${key}`, "pinned");
  if (superpins) seen.set("pin-order", superpins.threadKeys.join());
  return seen;
}

function shownGrouping({ projectGrouping, projectGroupingOverrides }: Grouping) {
  return new Map([
    ["grouping", projectGrouping],
    ...Object.entries(projectGroupingOverrides).map(([key, mode]) => [`grouping:${key}`, mode]),
  ] as Array<[string, string]>);
}

function screenOf(device: Device): Shown {
  const app = device.use();
  const { spaces, ...hidden } = app.useSidebarSpacesStore.getState();
  const settings = app.getClientSettings();
  return shown({
    spaces: {
      ...hidden,
      version: 1,
      spaces: spaces.filter((space) => !space.temporary),
      projectGrouping: settings.sidebarProjectGroupingMode,
      projectGroupingOverrides: settings.sidebarProjectGroupingOverrides,
    },
    groups: { version: 1, outer: app.useGroupNestingStore.getState().links },
    superpins: { version: 1, threadKeys: app.useSuperpins.getState().keys },
  });
}

const temporaryOn = (device: Device) =>
  device
    .use()
    .useSidebarSpacesStore.getState()
    .spaces.flatMap((space) => (space.temporary ? [space.name] : []))
    .toSorted();

interface Change {
  readonly at: number;
  readonly by: Device;
  readonly label: string;
  readonly thing: string;
  readonly before: string;
  readonly after: string;
  /** Storage refused it, so a restart may forget it. */
  readonly unsaved: boolean;
  /** Back to what this device and the service both had: no change at all. */
  readonly back: boolean;
  /** When this device first saw that the service has it too. */
  arrived: number | null;
  /** Ends where his edits since then began, so nobody's edit was changed by it. */
  readonly undoes: boolean;
}

type Edit = [label: string, action: () => unknown];

interface Offer {
  readonly at: number;
  readonly sides: readonly [Shown, Shown];
  /** What he could read there. Everything, when the whole copy is replaced as he was told before. */
  readonly text: string | null;
}

const documentOf = (thing: string) =>
  thing.startsWith("grouping")
    ? "grouping"
    : thing.startsWith("in:")
      ? "groups"
      : /^(?:superpin|pin-order)/.test(thing)
        ? "superpins"
        : "spaces";

/** Which Spaces and pins there are is looked at by itself, so an order is only about what both have. */
function sameOrder(one = "", other = "") {
  const [mine, theirs] = [one.split(","), other.split(",")];
  const both = (ids: string[]) => ids.filter((id) => mine.includes(id) && theirs.includes(id));
  return both(mine).join() === both(theirs).join();
}

/** Whether the notice names this, so that he knew what he chose about. */
function names({ sides, text }: Offer, thing: string): boolean {
  if (text === null) return true;
  const document = documentOf(thing);
  if (document === "grouping") return /Project grouping/.test(text);
  if (document === "groups") return /groups inside groups/i.test(text);
  if (document === "superpins") return /superpins/i.test(text);
  if (/^(?:hidden|rule)/.test(thing)) return /hidden items/i.test(text);
  if (thing === "automations") return /Automations Space/.test(text);
  if (thing === "order") {
    return sameOrder(sides[0].get(thing), sides[1].get(thing)) || /order of Spaces/i.test(text);
  }
  const id = thing.split(":").slice(1).join(":");
  const words = new Set(text.split(/[ ,.]+/));
  const named = sides
    .flatMap((side) => [...side])
    .some(
      ([key, name]) => key.startsWith("name:") && id.startsWith(key.slice(5)) && words.has(name),
    );
  return named || /\d+ more Spaces/.test(text);
}

/** The two copies in a question or behind "Use it after all". */
function sidesOf(offer: { readonly mine: object; readonly theirs: object }): [Shown, Shown] {
  const contents = (copies: object) =>
    "projectGrouping" in copies ? shownGrouping(copies as Grouping) : shown(copies);
  return [contents(offer.mine), contents(offer.theirs)];
}

/** Each as often as it stands here. */
const often =
  "switch switch edit edit edit undo undo undo undo grouping same same apart apart apart regroup regroup sync sync both during during fault fault fault saves saves choose choose choose late late restart vanish vanish".split(
    " ",
  );
const ofGrouping = /overrid|grouping/;
const undoing = /^(?:un|drop|take)/;

/** Without the documents that nobody has shared yet. */
async function onService(): Promise<Partial<SpaceContents>> {
  const names = ["spaces", "groups", "superpins"] as const;
  const there = names.filter((name) =>
    NodeFS.existsSync(
      NodePath.join(directory, name === "spaces" ? "spaces.json" : `spaces.${name}.json`),
    ),
  );
  return Object.fromEntries(
    await Promise.all(there.map(async (name) => [name, (await served(name)).content])),
  );
}

async function play(seed: number, steps: number) {
  const { chance, pick } = random(seed);
  await startService();
  const devices = [newDevice(), newDevice()] as const;
  const nameOf = new Map<Device, string>([
    [devices[0], "one"],
    [devices[1], "two"],
  ]);
  const log: string[] = [];
  const offers: Offer[] = [];
  let changes: Change[] = [];
  /** Names what is made. The clock also moves for what isn't an edit. */
  let serial = 0;
  let clock = 0;
  let settling = false;
  const temporary = new Map<Device, string[]>(devices.map((device) => [device, []]));
  /**
   * What each device last knew to be shared. Null is not known. So is all of it on a device that isn't
   * in `informed`, and on the others a thing that isn't listed is known to be absent.
   */
  const common = new Map<Device, Map<string, string | null>>(
    devices.map((device) => [device, new Map()]),
  );
  const informed = new Set<Device>();
  const answered = new Map<Device, number>();
  /** Devices that couldn't save an edit. */
  const refused = new Set<Device>();
  const look = (device: Device, before = screenOf(device)) => {
    if (device.reads() === answered.get(device)) return;
    answered.set(device, device.reads());
    clock += 1;
    const there = shown(device.known());
    const here = screenOf(device);
    const { status, question } = state(device);
    // It knows what is shared when it says so, or when it puts the other copy on screen.
    const says = ["shared", "choose", "grouping"].includes(status);
    if (says) informed.add(device);
    const asked: ReadonlyArray<string | undefined> =
      question?.about === "copies" ? Object.keys(question.mine) : [question?.about];
    const last = common.get(device)!;
    for (const thing of new Set([...there.keys(), ...here.keys(), ...last.keys()])) {
      const value = here.get(thing) ?? "";
      const shared = there.get(thing) ?? "";
      if (value !== shared) {
        // Asked about, or changed on both: then going back to what both had is an edit too.
        const had = last.get(thing) ?? "";
        const apart = value !== had && shared !== had;
        if (says && (apart || asked.includes(documentOf(thing)))) last.set(thing, null);
        continue;
      }
      if (!says && value === (before.get(thing) ?? "")) continue;
      last.set(thing, value);
      // His edits since the last time arrive together.
      const waiting = changes.filter(
        (each) =>
          each.by === device && each.thing === thing && each.arrived === null && !each.undoes,
      );
      if (waiting.at(-1)?.after !== value) continue;
      for (const change of waiting) change.arrived = clock;
    }
  };
  /** Questions and put-aside copies he may still click on late. */
  const old = new Map<Device, Array<() => Promise<unknown>>>(devices.map((device) => [device, []]));

  const state = (device: Device) => device.use().useSpaceEditing.getState();
  const note = (text: string) => log.push(`${serial}. ${text}`);
  /** The saved edits that this one undoes before they were shared. */
  const undoneBy = (own: Pick<Change, "by" | "thing" | "before" | "after" | "unsaved">) => {
    const undone: Change[] = [];
    // A send without an answer may have been taken, and is finished before anything else. So that's shared.
    const sent = own.by.use().readEditingRecord()?.sent;
    const left = sent ? shown({ [sent.document]: sent.content }) : null;
    const isSent = ({ thing, after }: Change) =>
      sent?.document === documentOf(thing).replace("grouping", "spaces") &&
      (left?.get(thing) ?? "") === after;
    let start = own.before;
    for (const each of own.unsaved ? [] : changes.toReversed()) {
      if (each.by !== own.by || each.thing !== own.thing) continue;
      if (each.arrived !== null || each.unsaved || isSent(each)) break;
      undone.push(each);
      if (each.undoes) continue;
      if (each.after !== start) break;
      start = each.before;
      if (start === own.after) return undone;
    }
    return [];
  };
  const noticed = (device: Device, label: string, before: Shown, after: Shown) => {
    for (const thing of new Set([...before.keys(), ...after.keys()])) {
      const [was, now] = [before.get(thing) ?? "", after.get(thing) ?? ""];
      if (was === now || thing.startsWith("~")) continue;
      // A Mac that follows sets its project grouping back, as before.
      if (thing.startsWith("grouping") && device.use().readFollowing()) continue;
      const unsaved = device.hasFailed();
      const last = common.get(device)!.get(thing);
      const back = (last === undefined && informed.has(device) ? "" : last) === now;
      const own = { by: device, label, thing, before: was, after: now, unsaved };
      const undone = undoneBy(own);
      changes = changes.filter((change) => !undone.includes(change));
      changes.push({ ...own, at: ++clock, back, arrived: null, undoes: undone.length > 0 });
    }
  };
  const edit = async (device: Device, label: string, action: () => unknown) => {
    const before = screenOf(device);
    device.countSaves();
    const done = action();
    const after = screenOf(device);
    await done;
    serial += 1;
    if (device.hasFailed()) refused.add(device);
    note(`${nameOf.get(device)}: ${label}${device.hasFailed() ? " (not saved)" : ""}`);
    noticed(device, label, before, after);
  };

  /** Mostly what was made last: undoing that soon is where things went wrong. */
  const recent = <T>(from: readonly T[]): T => (chance(0.7) ? from.at(-1)! : pick(from));

  const someEdit = (device: Device, only?: RegExp) => {
    const app = device.use();
    const store = app.useSidebarSpacesStore.getState();
    const permanent = store.spaces.filter((space) => !space.temporary);
    const id = permanent.length > 0 ? pick(permanent).id : null;
    const n = serial + 1;
    const patch = (change: object) => () => app.persistClientSettingsPatch(change);
    const { sidebarProjectGroupingOverrides: overrides } = app.getClientSettings();
    const edits: Array<Edit | null | undefined | ""> = [
      id && [`rename ${id} to N${n}`, () => store.renameSpace(id, `N${n}`)],
      [`hide t${n}`, () => store.setThreadHidden(`h:t${n}`, true)],
      [`superpin p${n}`, () => app.superpinThread(`h:p${n}`)],
      [`put g${n} inside`, () => app.placeGroup(threadGroup(`g${n}`), threadGroup("outer"))],
      [
        `override o${n}`,
        patch({ sidebarProjectGroupingOverrides: { ...overrides, [`h:o${n}`]: "separate" } }),
      ],
    ];
    {
      const color = `#${n.toString(16).padStart(6, "0")}`;
      const mine = permanent.find((space) => space.id === id);
      const { keys: pins } = app.useSuperpins.getState();
      const inner = Object.keys(app.useGroupNestingStore.getState().links);
      const temporaries = store.spaces.filter((space) => space.temporary);
      const group = pick(permanent.flatMap((space) => space.groupIds ?? []));
      const kept = temporary.get(device)!;
      edits.push(
        [`add S${n}`, () => store.addSpace(`S${n}`, [`r${n}`])],
        id && [`color ${id}`, () => store.setSpaceLook(id, { color })],
        id && [`delete ${id}`, () => store.removeSpace(id)],
        id && [`list r${n}`, () => store.toggleMember(id, "projectKeys", `r${n}`)],
        id && [`list g${n}`, () => store.toggleMember(id, "groupIds", `g${n}`)],
        mine?.groupIds?.[0]
          ? ["unlist a group", () => store.toggleMember(mine.id, "groupIds", mine.groupIds![0]!)]
          : null,
        id && group
          ? [
              `move ${group} to ${id}`,
              () => store.takeGroups(id, [{ groupId: group, projectRefs: [] }]),
            ]
          : null,
        id && [`place ${id}`, () => store.placeSpace(id, pick([...permanent]).id)],
        [`rule ${n}`, () => store.addHiddenRule({ pattern: `^${n}` })],
        store.hiddenRules[0]
          ? ["drop a rule", () => store.removeHiddenRule(recent(store.hiddenRules).id)]
          : null,
        store.hiddenThreadKeys[0]
          ? ["unhide", () => store.setThreadHidden(recent(store.hiddenThreadKeys), false)]
          : null,
        ["automations", () => store.setAutomationsSpaceEnabled(!store.automationsSpaceEnabled)],
        pins[0] ? ["unpin", () => app.removeSuperpin(recent(pins))] : null,
        pins[0] ? ["unpin", () => app.removeSuperpin(recent(pins))] : null,
        pins[1] ? ["move a pin", () => app.moveSuperpin(pick(pins), pick(pins))] : null,
        inner[0]
          ? ["take a group out", () => app.placeGroup(threadGroup(recent(inner)), null)]
          : null,
        [
          "grouping mode",
          patch({
            sidebarProjectGroupingMode: pick(["repository", "repository_path", "separate"]),
          }),
        ],
        Object.keys(overrides)[0]
          ? [
              "drop an override",
              () => {
                const { [recent(Object.keys(overrides))]: _gone, ...rest } = overrides;
                return patch({ sidebarProjectGroupingOverrides: rest })();
              },
            ]
          : null,
        [
          `temporary T${n}`,
          () => {
            if (store.addSpace(`T${n}`, [], [], true)) kept.push(`T${n}`);
          },
        ],
        temporaries[0]
          ? [
              "make it permanent",
              () => {
                store.setTemporary(temporaries[0]!.id, false);
                const now = app.useSidebarSpacesStore.getState().spaces;
                const done = now.some(
                  ({ id, temporary }) => id === temporaries[0]!.id && !temporary,
                );
                if (done && kept.includes(temporaries[0]!.name))
                  kept.splice(kept.indexOf(temporaries[0]!.name), 1);
              },
            ]
          : null,
      );
    }
    const possible = edits.filter((entry): entry is Edit => !!entry);
    const wanted = possible.filter(([label]) => !only || only.test(label));
    return pick(wanted.length > 0 ? wanted : possible);
  };

  /** The same edit on both, before either has seen the other's. */
  const same = async (kind = pick(["superpin", "hide", "put inside", "override"] as const)) => {
    const n = serial + 1;
    for (const each of devices) {
      const app = each.use();
      await edit(each, `${kind} ${n} on both`, () =>
        kind === "superpin"
          ? app.superpinThread(`h:p${n}`)
          : kind === "hide"
            ? app.useSidebarSpacesStore.getState().setThreadHidden(`h:t${n}`, true)
            : kind === "override"
              ? app.persistClientSettingsPatch({
                  sidebarProjectGroupingOverrides: {
                    ...app.getClientSettings().sidebarProjectGroupingOverrides,
                    [`h:o${n}`]: "separate",
                  },
                })
              : app.placeGroup(threadGroup(`g${n}`), threadGroup("outer")),
      );
    }
  };

  const sync = async (device: Device) => {
    const before = screenOf(device);
    await device.sync();
    look(device, before);
  };
  const syncBoth = async () => {
    for (const each of devices) await sync(each);
  };

  const choose = async (device: Device, late = false, wanted?: "mine" | "theirs") => {
    const clicks = old.get(device)!;
    const { question, aside } = state(device);
    if (late && clicks.length > 0) {
      note(`${nameOf.get(device)}: late click`);
      await pick(clicks)();
      return;
    }
    const clickOn = (
      offer: { mine: object; theirs: object },
      text: string,
      action: () => Promise<unknown>,
    ) => {
      const sides = sidesOf(offer);
      const about = question?.about;
      const click = async () => {
        const at = ++clock;
        const before = screenOf(device);
        device.use();
        // The choice can meet a settings file that can't be written.
        const fails = !settling && chance(0.15);
        if (fails) device.saveSettings(false);
        await action();
        if (fails) device.saveSettings(true);
        const now = state(device);
        // Asked again, or nothing done yet: then this wasn't a choice.
        const { takingOver } = device.use().useSpaceFollow.getState();
        if (takingOver || (offer === aside ? now.aside === null : now.question?.about !== about)) {
          offers.push({ at, sides, text });
          // Putting a copy back is an edit too.
          if (offer === aside) noticed(device, "puts it back", before, screenOf(device));
        }
        look(device, before);
      };
      clicks.push(click);
      return click;
    };
    if (question) {
      const side = wanted ?? pick(["mine", "theirs"] as const);
      note(`${nameOf.get(device)}: chooses ${side}`);
      const { title, text } = device.use().describeQuestion(question);
      await clickOn(question, `${title}. ${text}`, () =>
        device.use().answerSpaces(side, question),
      )();
      if (!wanted && state(device).aside && chance(0.3)) await choose(device);
    } else if (aside && state(device).status === "shared") {
      note(`${nameOf.get(device)}: uses it after all`);
      await clickOn(aside, describeDifference(aside.mine, aside.theirs), () =>
        device.use().putSpacesBack(aside),
      )();
    }
  };

  const restart = async (device: Device, last = false) => {
    const before = screenOf(device);
    await device.open();
    const now = screenOf(device);
    // What storage had refused can be gone, and only that. Not when the same was changed and saved since.
    changes = changes.filter(
      ({ by, unsaved, thing, after, at }) =>
        !(
          by === device &&
          unsaved &&
          !changes.some(
            (other) => other.by === by && other.thing === thing && other.at > at && !other.unsaved,
          ) &&
          (now.get(thing) ?? "") !== after &&
          now.get(thing) !== before.get(thing)
        ),
    );
    // Before anything interrupted is finished: refused, or an edit like any other.
    if (!last && chance(0.4)) {
      const [label, action] = someEdit(device);
      await edit(device, `${label}, right after the start`, action);
    }
    const started = screenOf(device);
    await device.start();
    look(device, started);
  };

  const join = async (device: Device) => {
    const before = screenOf(device);
    const { removedLast } = device.use().useSidebarSpacesStore.getState();
    const contents = await onService();
    note(`${nameOf.get(device)}: turns editing on`);
    const at = ++clock;
    await device.join();
    device.whileSwitching(undefined);
    device.meanwhile(undefined);
    // Never having had a Space it takes over the shared copy, as Settings said before.
    if (before.get("order") === "" && !removedLast && state(device).on) {
      offers.push({ at, sides: [before, shown(contents)], text: null });
    }
    look(device, before);
  };

  const follow = async (device: Device) => {
    note(`${nameOf.get(device)}: turns following on`);
    const contents = await onService();
    const asked = await device.use().followSpaces();
    const here = screenOf(device);
    // Never having had anything of its own there is nothing to ask.
    const own = /^(?:name|hidden|rule|in|superpin):|^hidden-/;
    const { removedLast } = device.use().useSidebarSpacesStore.getState();
    const has = removedLast || [...here.keys()].some((thing) => own.test(thing));
    if (device.use().readFollowing() && !has) {
      offers.push({ at: ++clock, sides: [here, shown(contents)], text: null });
    }
    if (!asked || typeof asked === "string" || chance(0.3)) return;
    const { title, text } = device.use().describeReplacement(asked);
    const at = ++clock;
    if ((await device.use().followSpaces(undefined, asked)) === null) {
      note(`${nameOf.get(device)}: agrees to replace its own`);
      offers.push({ at, sides: sidesOf(asked), text: `${title} ${text}` });
    }
  };
  /** Takes in what is shared, mostly after the other one changed something, and may stop again. */
  const followed = async (device: Device) => {
    const other = devices.find((each) => each !== device)!;
    if (chance(0.6)) {
      const [label, action] = someEdit(other);
      await edit(other, label, action);
      await sync(other);
    }
    // Refused, all but the grouping, which the next check sets back.
    const [label, action] = someEdit(device, /^(?:rename|hide|superpin|put)/);
    const before = screenOf(device);
    await action();
    expect(screenOf(device), `${label}, while following`).toEqual(before);
    await device.use().refreshFollowedSpaces();
    note(`${nameOf.get(device)}: followed`);
    if (chance(0.5)) await device.use().stopFollowing();
  };

  const [one, two] = devices;
  await one.open();
  one.use().useSidebarSpacesStore.getState().addSpace("Studio", ["studio"]);
  one.use().useSidebarSpacesStore.getState().addSpace("Garden", ["garden"], ["glaze", "warp"]);
  // Sometimes nobody has shared any of these yet.
  if (chance(0.7)) one.use().superpinThread("h:start");
  if (chance(0.7)) one.use().placeGroup(threadGroup("nib"), threadGroup("ink"));
  await one.join();
  await two.open();
  await two.join();
  expect(screenOf(two)).toEqual(screenOf(one));
  for (const device of devices) look(device, new Map());

  for (let step = 0; step < steps; step++) {
    const device = pick(devices);
    const kind = pick(often);
    switch (kind) {
      case "edit":
      case "undo":
      case "grouping": {
        const [label, action] = someEdit(
          device,
          kind === "grouping" ? ofGrouping : kind === "undo" ? undoing : undefined,
        );
        await edit(device, label, action);
        break;
      }
      case "same":
        await same();
        break;
      case "sync":
        note(`${nameOf.get(device)}: sync`);
        await sync(device);
        break;
      case "both":
        await syncBoth();
        note("both sync");
        break;
      case "during": {
        const more = [someEdit(device), someEdit(device)].slice(chance(0.5) ? 1 : 0);
        device.meanwhile(async () => {
          for (const [label, action] of more) await edit(device, `${label}, meanwhile`, action);
        });
        note(`${nameOf.get(device)}: sync with edits meanwhile`);
        await sync(device);
        device.meanwhile(undefined);
        break;
      }
      case "switch": {
        const whileSwitching = () => {
          if (chance(0.5)) return;
          // Only T3's own settings still take one then.
          const [label, action] = someEdit(device, chance(0.5) ? ofGrouping : undefined);
          const hook = chance(0.5) ? device.whileSwitching : device.meanwhile;
          hook(() => edit(device, `${label}, while switching`, action));
        };
        if (chance(0.6)) await sync(device);
        whileSwitching();
        if (chance(0.3)) await follow(device);
        else await device.use().stopSpaceEditing();
        device.whileSwitching(undefined);
        device.meanwhile(undefined);
        note(
          `${nameOf.get(device)}: turns editing off${state(device).on ? ", but it stays on" : ""}`,
        );
        if (state(device).on) break;
        informed.delete(device);
        common.get(device)!.clear();
        if (device.use().readFollowing()) await followed(device);
        for (let more = 0; more < 2; more++) {
          if (!chance(0.4)) continue;
          const [label, action] = someEdit(device);
          await edit(device, `${label}, while off`, action);
        }
        if (chance(0.25)) {
          await edit(device, "deletes all Spaces, while off", () => {
            const { spaces, removeSpace } = device.use().useSidebarSpacesStore.getState();
            for (const { id, temporary } of spaces) if (!temporary) removeSpace(id);
          });
        }
        whileSwitching();
        if (chance(0.4)) {
          await follow(device);
          if (device.use().readFollowing()) await followed(device);
        }
        await join(device);
        break;
      }
      case "apart": {
        // Leaves a question open on the second one, often beside something both have.
        if (chance(0.6)) await same(chance(0.4) ? "override" : undefined);
        const kind = pick([/^rename/, /^superpin/, /^put/]);
        for (const each of devices) {
          const [label, action] = someEdit(each, kind);
          await edit(each, label, action);
        }
        for (const each of devices) {
          await sync(each);
          if (state(each).question?.about === "grouping") await choose(each, false, "mine");
        }
        note("both synced, edited apart");
        const asked = devices.find((each) => state(each).question) ?? device;
        if (chance(0.6)) {
          const [label, action] = someEdit(asked, pick([undoing, /^drop an override/]));
          await edit(asked, `${label}, with a question open`, action);
          if (chance(0.5)) await choose(asked);
        }
        break;
      }
      case "regroup": {
        // The other one's project grouping arrives, something fails, and this one goes back to its own.
        const other = devices.find((each) => each !== device)!;
        const [label, action] = someEdit(other, ofGrouping);
        await edit(other, label, action);
        await sync(other);
        if (state(other).question?.about === "grouping") await choose(other, false, "mine");
        const { sidebarProjectGroupingMode, sidebarProjectGroupingOverrides } = device
          .use()
          .getClientSettings();
        const from = pick([0, 1, 2, 3, 4, 5, 6, 7]);
        note(`${nameOf.get(device)}: saves fail from ${from}, then sync`);
        device.failSaves((count) => count >= from);
        await sync(device);
        device.failSaves(() => false);
        if (chance(0.7)) {
          await edit(device, "grouping back", () =>
            device.use().persistClientSettingsPatch({
              sidebarProjectGroupingMode,
              sidebarProjectGroupingOverrides,
            }),
          );
        }
        if (chance(0.7)) {
          note(`${nameOf.get(device)}: restart`);
          await restart(device);
        }
        break;
      }
      case "fault": {
        const fault = pick(["offline", "lost", "late", "settings"] as const);
        note(`${nameOf.get(device)}: ${fault}, with an edit and a sync`);
        if (fault === "settings") device.saveSettings(false);
        else device.network(fault);
        const [label, action] = someEdit(device, fault === "settings" ? ofGrouping : undefined);
        await edit(device, label, action);
        await sync(device);
        if (chance(0.3)) break;
        device.saveSettings(true);
        device.network("ok");
        if (chance(0.5)) await device.deliverLate();
        break;
      }
      case "restart":
        note(`${nameOf.get(device)}: restart`);
        await restart(device);
        break;
      case "saves": {
        const from = chance(0.3) ? Number.POSITIVE_INFINITY : pick([0, 1, 2, 3, 4, 5, 6, 7]);
        const all = chance(0.5);
        note(`${nameOf.get(device)}: saves fail from ${from}${all ? "" : " once"}, then sync`);
        device.failSaves((count) => (all ? count >= from : count === from));
        await sync(device);
        if (chance(0.5)) await choose(device);
        device.failSaves(() => false);
        if (device.hasFailed() || chance(0.3)) {
          if (chance(0.5)) {
            const [label, action] = someEdit(device, chance(0.5) ? ofGrouping : undefined);
            await edit(device, label, action);
          }
          if (chance(0.5)) await restart(device);
        }
        break;
      }
      case "choose":
        await choose(device);
        break;
      case "late":
        await choose(device, true);
        break;
      case "vanish": {
        const files = ["spaces.json", "spaces.superpins.json"].map((name) =>
          NodePath.join(directory, name),
        );
        const file = pick(files.filter((name) => NodeFS.existsSync(name)));
        NodeFS.renameSync(file, `${file}.away`);
        note(`${nameOf.get(device)}: sync while ${NodePath.basename(file)} is missing`);
        // It says nothing about what is shared then, but a copy it already had can be put on screen.
        await sync(device);
        const back = NodeFS.existsSync(file);
        NodeFS.renameSync(`${file}.away`, file);
        expect(back, `seed ${seed}: wrote a missing document again\n${log.join("\n")}`).toBe(false);
      }
    }
    look(device);
  }

  // Everyone is back online, and saving works.
  settling = true;
  for (const device of devices) {
    device.failSaves(() => false);
    device.saveSettings(true);
    device.network("ok");
    await device.deliverLate();
  }
  let calm = 0;
  for (let turn = 0; turn < 40 && calm < 4; turn++) {
    const device = devices[turn % 2]!;
    if (state(device).on) await sync(device);
    else await join(device);
    if (state(device).status === "empty") {
      if (device.use().readFollowing()) await device.use().stopFollowing();
      await edit(device, "makes a first Space", () =>
        device
          .use()
          .useSidebarSpacesStore.getState()
          .addSpace(`S${serial + 1}`, []),
      );
    }
    if (state(device).status === "unsaved") {
      if (!refused.has(device)) throw new Error(`Nothing is unsaved\n${log.join("\n")}`);
      // As the notice says: change it once more.
      const app = device.use();
      await edit(device, "saves it again", () => {
        app.useSidebarSpacesStore.getState().addSpace(`S${serial + 1}`, []);
        app.placeGroup(threadGroup(`g${serial + 1}`), threadGroup("outer"));
      });
    }
    const asked = state(device).question !== null;
    if (asked) await choose(device);
    look(device);
    calm = !asked && state(device).status === "shared" ? calm + 1 : 0;
  }
  const story = () => `seed ${seed}\n${log.join("\n")}`;
  for (const device of devices) expect(state(device).status, story()).toBe("shared");

  const documents = await onService();
  expect(parseSpaceSnapshot(documents.spaces), story()).not.toBeNull();
  if (documents.groups) expect(parseGroupLinks(documents.groups), story()).not.toBeNull();
  if (documents.superpins) expect(parseSuperpins(documents.superpins), story()).not.toBeNull();
  const result = shown(documents);
  for (const device of devices) {
    await restart(device, true);
    // T3 can show a grouping that it failed to save. That is asked about, never sent.
    if (state(device).status === "grouping") {
      await choose(device, false, "theirs");
      await restart(device, true);
    }
    expect(state(device).status, story()).toBe("shared");
    const here = screenOf(device);
    const differ = [...new Set([...here.keys(), ...result.keys()])].filter(
      (thing) => (here.get(thing) ?? "") !== (result.get(thing) ?? ""),
    );
    if (differ.length > 0) throw new Error(`Different: ${differ.join(", ")}\n${story()}`);
    expect(temporaryOn(device), story()).toEqual(temporary.get(device)!.toSorted());
  }

  const lost = changes.filter(
    ({ at, by, thing, after, back }) =>
      !back &&
      (result.get(thing) ?? "") !== after &&
      !(thing.endsWith("order") && sameOrder(result.get(thing), after)) &&
      !changes.some(
        (other) =>
          other.thing === thing &&
          !other.undoes &&
          other.before === after &&
          // Made on it later, or on the same without knowing of each other: then either order is right.
          (other.at > at || (other.by !== by && (other.arrived ?? 0) > at)),
      ) &&
      !offers.some((offer) => {
        const [mine, theirs] = offer.sides.map((side) => side.get(thing) ?? "");
        return (
          offer.at > at &&
          mine !== theirs &&
          (mine === after || theirs === after) &&
          names(offer, thing)
        );
      }),
  );
  const told = lost.map(
    ({ at, by, label, thing, before, after }) =>
      `${at}. ${nameOf.get(by)}: ${label} (${thing}: ${before} -> ${after})`,
  );
  if (told.length > 0) throw new Error(`Lost ${told.join(", ")}\n${story()}`);
}

/** First seed, last seed and steps, for a longer run. */
const [from, to, steps = 40] = (process.env.SPACES_SEEDS ?? "").split("-").map(Number);
// These few notice each of the ways to lose an edit that this was written after.
const seeds = to
  ? Array.from({ length: to - from! + 1 }, (_, index) => from! + index)
  : [8, 20, 22, 28, 35, 45];

it(
  `loses no edit in ${seeds.length} random sequences`,
  async () => {
    const failures: string[] = [];
    for (const seed of seeds) {
      try {
        await play(seed, steps);
      } catch (error) {
        failures.push(String((error as Error).message));
      }
      stopServices();
    }
    if (failures.length > 0) {
      throw new Error(`${failures.length} failed of ${seeds.length}\n\n${failures.join("\n\n")}`);
    }
  },
  seeds.length * 10_000,
);
