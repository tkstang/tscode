// oxlint-disable effecttsgo/global-date, effecttsgo/global-timers -- voice runs outside Effect
// Custom (tkstang/voice): feedback about voice, kept on the device until the Switchboard owner has
// it, so that a failed send never loses Thomas's words. See fork/features/voice.md.
import type { VoiceFeedback } from "./keyEndpoint.logic.ts";

const KEPT = 10;
const KEPT_MS = 30 * 24 * 60 * 60_000;
/** Voice says it is saved rather than stay silent for longer. */
const ANSWER_WITHIN_MS = 5_000;

export type FeedbackReport = Omit<VoiceFeedback, "client" | "app">;
interface Kept extends FeedbackReport {
  readonly id: string;
  readonly at: number;
  /** The endpoint it was meant for: it never goes to one set since. */
  readonly to: string;
}

export interface VoiceFeedbackPlatform {
  readonly newId: () => string;
  /** Where feedback goes now, without the token; undefined when voice isn't set up. */
  readonly destination: () => Promise<string | undefined>;
  /** True once the owner has it. Only to `to`: false when that isn't where feedback goes any more. */
  readonly send: (report: FeedbackReport & { readonly id: string }, to: string) => Promise<boolean>;
  readonly store: {
    readonly load: () => Promise<unknown>;
    readonly save: (value: unknown) => Promise<void>;
  };
}

const isKept = (value: unknown): value is Kept => {
  if (typeof value !== "object" || value === null) return false;
  const { id, at, to, text } = value as Record<string, unknown>;
  return (
    typeof id === "string" &&
    typeof at === "number" &&
    typeof to === "string" &&
    typeof text === "string" &&
    Date.now() - at < KEPT_MS
  );
};

const withoutConversation = ({ transcript: _transcript, about: _about, ...rest }: Kept): Kept =>
  rest;

export class FeedbackOutbox {
  readonly #platform: VoiceFeedbackPlatform;
  /** Storage steps run in turn, each on what is stored then; sending never holds them up. */
  #storing: Promise<unknown> = Promise.resolve();
  #sending: Promise<unknown> = Promise.resolve();
  #forgotten = 0;

  constructor(platform: VoiceFeedbackPlatform) {
    this.#platform = platform;
  }

  /** Changes each time conversations are forgotten. */
  forgotten(): number {
    return this.#forgotten;
  }

  /** Keeps the report, then sends what is kept. `since`: `forgotten()` before its words were read. */
  async file(report: FeedbackReport, since: number): Promise<"sent" | "kept" | "lost"> {
    const to = await this.#platform.destination().catch(() => undefined);
    if (to === undefined) return "lost";
    const kept: Kept = { ...report, id: this.#platform.newId(), at: Date.now(), to };
    // Judged as each is used: he may have had the conversation forgotten meanwhile.
    const allowed = () => (since === this.#forgotten ? kept : withoutConversation(kept));
    const stored = await this.#update((all) => [...all, allowed()].slice(-KEPT));
    if (stored === undefined) return (await this.#send(allowed())) ? "sent" : "lost";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), ANSWER_WITHIN_MS);
    });
    const sent = this.sendKept();
    const outcome = await Promise.race([sent, late]);
    clearTimeout(timer);
    return outcome !== "late" && outcome.has(kept.id) ? "sent" : "kept";
  }

  /** Sends what is kept, oldest first, until one fails. The IDs that went. */
  sendKept(): Promise<ReadonlySet<string>> {
    const next = this.#sending.then(async () => {
      const gone = new Set<string>();
      for (const { id } of (await this.#update((all) => all)) ?? []) {
        const to = await this.#platform.destination().catch(() => undefined);
        // Read again just before it goes: what it holds may have been forgotten since, or be as it is read.
        const since = this.#forgotten;
        const kept = (await this.#update((all) => all))?.find((each) => each.id === id);
        if (kept === undefined || kept.to !== to) continue;
        const allowed = since === this.#forgotten ? kept : withoutConversation(kept);
        if (!(await this.#send(allowed))) break;
        gone.add(id);
        await this.#update((all) => all.filter((each) => each.id !== id));
      }
      return gone;
    });
    this.#sending = next.catch(() => undefined);
    return next.catch(() => new Set<string>());
  }

  /** Drops the conversations from reports still kept. What he said of voice stays. */
  async forgetTranscripts(): Promise<boolean> {
    this.#forgotten += 1;
    const left = await this.#update((all) => all.map(withoutConversation));
    return left !== undefined;
  }

  #send({ at: _at, to, ...report }: Kept): Promise<boolean> {
    return this.#platform.send(report, to).catch(() => false);
  }

  /** Changes what is stored now. Undefined when the store refused. */
  #update(change: (all: readonly Kept[]) => readonly Kept[]): Promise<readonly Kept[] | undefined> {
    const next = this.#storing.then(async () => {
      const stored = await this.#platform.store.load();
      const all = Array.isArray(stored) ? stored.filter(isKept) : [];
      const changed = change(all);
      if (JSON.stringify(changed) !== JSON.stringify(stored ?? []))
        await this.#platform.store.save(changed);
      return changed;
    });
    this.#storing = next.catch(() => undefined);
    return next.catch(() => undefined);
  }
}
