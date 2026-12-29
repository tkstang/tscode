import * as Schema from "effect/Schema";
import { completedBulkSend, initialBulkSend, type BulkSendState } from "./bulkSendStore.ts";

const result = Schema.Literals(["sent", "queued", "unknown", "failed", "skipped", "sending"]);
const draft = Schema.Struct({
  text: Schema.String,
  pickedSkills: Schema.Array(Schema.String),
  source: Schema.Literals(["threads", "group"]),
  openedWith: Schema.Array(Schema.String),
  threadKeys: Schema.Array(Schema.String),
  results: Schema.Record(Schema.String, result),
  sentTexts: Schema.Record(Schema.String, Schema.String),
  earlier: Schema.Record(Schema.String, Schema.Array(Schema.Tuple([Schema.String, result]))),
});

export function saveBulkDraft(state: BulkSendState): string | null {
  if (!state.text || completedBulkSend(state)) return null;
  const earlier = Object.fromEntries(
    Object.entries(state.earlier).map(([key, history]) => [key, [...history]]),
  );
  return JSON.stringify({ ...state, earlier });
}

export function restoreBulkDraft(value: string): BulkSendState {
  const saved = Schema.decodeSync(Schema.fromJsonString(draft))(value);
  const state: BulkSendState = {
    ...saved,
    sending: false,
    openId: null,
    // After a process restart there's no reply to wait for. A retry could send it twice.
    results: Object.fromEntries(
      Object.entries(saved.results).map(([key, status]) => [
        key,
        status === "sending" ? "unknown" : status,
      ]),
    ),
    earlier: Object.fromEntries(
      Object.entries(saved.earlier).map(([key, history]) => [key, new Map(history)]),
    ),
  };
  return completedBulkSend(state) ? initialBulkSend : state;
}
