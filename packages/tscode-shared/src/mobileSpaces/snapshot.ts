import { ProjectIconOverride } from "@t3tools/contracts/project";
import { SidebarProjectGroupingMode } from "@t3tools/contracts/settings";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  ALL_SPACE_ID,
  AUTOMATIONS_SPACE_ID,
  type SidebarSpacesState,
} from "./sidebarSpaces.logic.ts";

export interface SpaceSnapshot extends Pick<
  SidebarSpacesState,
  "spaces" | "hiddenRules" | "hiddenProjectKeys" | "hiddenThreadKeys" | "automationsSpaceEnabled"
> {
  readonly version: 1;
  readonly projectGrouping: SidebarProjectGroupingMode;
  readonly projectGroupingOverrides: Record<string, SidebarProjectGroupingMode>;
}

const key = Schema.NonEmptyString.check(Schema.isTrimmed());
const scoped = key.check(Schema.isPattern(/^[^:]+:.+$/s));
const keys = Schema.Array(key).check(Schema.isUnique());
const scopedKeys = Schema.Array(scoped).check(Schema.isUnique());

const take = Schema.Struct({
  groupId: key,
  from: keys,
  projectRefs: scopedKeys,
});

const space = Schema.Struct({
  id: key,
  name: key,
  projectKeys: keys,
  groupIds: Schema.optionalKey(keys),
  threadKeys: Schema.optionalKey(scopedKeys),
  rest: Schema.optionalKey(Schema.Boolean),
  color: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i))),
  icon: Schema.optionalKey(ProjectIconOverride),
  takes: Schema.optionalKey(Schema.Array(take)),
});

const rule = Schema.Struct({
  id: key,
  target: Schema.Literals(["project", "thread"]),
  pattern: Schema.String,
  caseSensitive: Schema.Boolean,
  enabled: Schema.Boolean,
  action: Schema.Literals(["hide", "automation"]),
});

const decode = Schema.decodeUnknownOption(
  Schema.Struct({
    version: Schema.Literal(1),
    spaces: Schema.Array(space),
    hiddenRules: Schema.Array(rule),
    hiddenProjectKeys: scopedKeys,
    hiddenThreadKeys: scopedKeys,
    automationsSpaceEnabled: Schema.Boolean,
    projectGrouping: SidebarProjectGroupingMode,
    projectGroupingOverrides: Schema.Record(scoped, SidebarProjectGroupingMode),
  }),
  { onExcessProperty: "error" },
);

/** Reject a damaged document as a whole. A partial decode can silently change membership. */
export function parseSpaceSnapshot(value: unknown): SpaceSnapshot | null {
  const snapshot = Option.getOrNull(decode(value));
  if (!snapshot || !Equal.equals(snapshot, value)) return null;
  const ids = new Set([ALL_SPACE_ID, AUTOMATIONS_SPACE_ID]);
  let hasRest = false;
  for (const current of snapshot.spaces) {
    if (ids.has(current.id)) return null;
    ids.add(current.id);
    if (current.rest) {
      if (
        hasRest ||
        current.projectKeys.length ||
        current.groupIds?.length ||
        current.threadKeys?.length ||
        current.takes?.length
      )
        return null;
      hasRest = true;
    }
    const takes = current.takes ?? [];
    if (new Set(takes.map((entry) => entry.groupId)).size !== takes.length) return null;
  }
  if (new Set(snapshot.hiddenRules.map((entry) => entry.id)).size !== snapshot.hiddenRules.length) {
    return null;
  }
  return snapshot;
}
