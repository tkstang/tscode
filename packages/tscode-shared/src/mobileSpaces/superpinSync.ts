import { createCompanionSync, type CompanionPlatform } from "./companionSync.ts";
import { parseSuperpins } from "./superpins.ts";

export function createSuperpinSync(platform: CompanionPlatform) {
  const sync = createCompanionSync(platform, "superpins", parseSuperpins, {
    version: 1,
    threadKeys: [],
  });
  return {
    adopt: sync.adopt,
    subscribe: sync.subscribe,
    refresh: sync.refresh,
    isConfirmed: sync.isConfirmed,
    getKeys: () => sync.getSnapshot().threadKeys,
  };
}
