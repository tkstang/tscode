import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { heldNeeds } from "./sidebarSpaces.logic";

const held = new WeakMap<EnvironmentThreadShell, EnvironmentThreadShell>();
export function holdNeeds(thread: EnvironmentThreadShell): EnvironmentThreadShell {
  const previous = held.get(thread);
  if (previous) return previous;
  const copy = { ...thread, needsHeld: true as const };
  held.set(thread, copy);
  return copy;
}

export function markHeldNeeds(
  threads: readonly EnvironmentThreadShell[],
  test: ReturnType<typeof heldNeeds>,
) {
  if (!test) return threads;
  const marked = threads.map((thread) => (test(thread) ? holdNeeds(thread) : thread));
  return marked.some((thread, i) => thread !== threads[i]) ? marked : threads;
}
