// Custom (tkstang/voice): ported from Switchboard src/core/voice/handles.ts at 782442c.
import type { VoiceFile } from "./voiceReads.logic.ts";

/** Something `read_thread` can open: a message, or a file a message names. */
export type ReadableItem = {
  /** The thread it is in. */
  readonly itemKey: string;
  /** Its masked text as last read from the start, so later parts carry on in the same text. */
  parts?: readonly string[];
} & (
  | { readonly kind: "message"; readonly messageId: string }
  | { readonly kind: "file"; readonly file: VoiceFile; cutOff?: boolean }
);

/**
 * Per-session thread handles (voice design §4): the model names a thread
 * `t1`, `t2`, …, never by a T3 ID, environment ID or URL. One table per
 * voice session, dropped when it ends; the same item key keeps its handle
 * for the session's life.
 */
export class HandleTable {
  readonly #byKey = new Map<string, string>();
  readonly #byHandle = new Map<string, string>();
  /**
   * The open question (`questionSignature`) each item last had when its status was read, by item
   * key. An answer names options by number, so one meant for this must not reach the next.
   */
  readonly questionsRead = new Map<string, string>();

  /**
   * Items the model has been told wait on Thomas, by item key. His "yes" may be meant for that, so
   * once it's gone the words can't go on as a message of their own.
   */
  readonly asked = new Set<string>();

  /** What each item's status last said, by item key, in full: a result clips and leaves out. */
  readonly #statuses = new Map<string, { readonly question?: string; readonly all: string }>();
  readonly #repeats = new WeakSet<object>();
  readonly #changed = new WeakSet<object>();

  /** Thomas is told of this question without its status being read: the next read compares with it. */
  questionOffered(itemKey: string, signature: string, question: string): void {
    this.questionsRead.set(itemKey, signature);
    this.asked.add(itemKey);
    this.#statuses.set(itemKey, { all: "", ...this.#statuses.get(itemKey), question });
  }

  /** Records a status result against the one before it for the same item. */
  statusGiven(itemKey: string, result: object, now: { question?: string; all: string }): void {
    const before = this.#statuses.get(itemKey);
    // A status with no question open doesn't make him forget the one he heard.
    this.#statuses.set(itemKey, { ...(before?.question && { question: before.question }), ...now });
    if (before?.all === now.all) this.#repeats.add(result);
    else if (now.question !== undefined && (before?.question ?? now.question) !== now.question)
      this.#changed.add(result);
  }
  /** It says exactly what the last one for its thread did, so it brings nothing new to act on. */
  isRepeat(result: object): boolean {
    return this.#repeats.has(result);
  }
  /** Its question isn't the one read before, which is the one Thomas may have answered. */
  questionChanged(result: object): boolean {
    return this.#changed.has(result);
  }

  /** The item key's handle, issuing the next one on first sight. */
  handle(itemKey: string): string {
    let handle = this.#byKey.get(itemKey);
    if (handle === undefined) {
      handle = `t${this.#byKey.size + 1}`;
      this.#byKey.set(itemKey, handle);
      this.#byHandle.set(handle, itemKey);
    }
    return handle;
  }

  readonly #readables = new Map<string, ReadableItem>();
  readonly #readableHandles = new Map<string, string>();

  /** The handle of something `read_thread` can open (`m1`, `f1`), issued on first sight. */
  readableHandle(item: ReadableItem): string {
    const what =
      item.kind === "message"
        ? item.messageId
        : "path" in item.file
          ? item.file.path
          : item.file.id;
    const key = JSON.stringify([item.itemKey, item.kind, what]);
    let handle = this.#readableHandles.get(key);
    if (handle === undefined) {
      handle = `${item.kind === "message" ? "m" : "f"}${this.#readables.size + 1}`;
      this.#readableHandles.set(key, handle);
      this.#readables.set(handle, item);
    }
    return handle;
  }

  /** What such a handle names, if this session issued it. */
  readable(handle: string): ReadableItem | undefined {
    return this.#readables.get(handle);
  }

  /** The item key a handle names, if this session issued it. */
  itemKey(handle: string): string | undefined {
    return this.#byHandle.get(handle);
  }
}
