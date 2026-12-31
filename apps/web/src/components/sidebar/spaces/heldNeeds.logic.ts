import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import * as holds from "@tscode/shared/mobile-spaces/needHolds";
import { readThreadShells } from "~/state/entities";

export {
  markHeldNeeds,
  projectNeeds,
  silentNeed,
  type Holds,
} from "@tscode/shared/mobile-spaces/needHolds";

export const rolledNeeds = (thread: Thread) => holds.rolledNeeds(thread, readThreadShells);

export const compileHolds = (
  spaces: Parameters<typeof holds.compileHolds>[0],
  groups: Parameters<typeof holds.compileHolds>[1],
  choices: holds.NeedChoices,
  inside?: string,
) => holds.compileHolds(spaces, groups, choices, readThreadShells, inside);
