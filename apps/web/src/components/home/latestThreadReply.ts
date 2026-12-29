// Custom (tkstang/home-inbox, tkstang/captains-list): one thread's latest finished reply, for
// Home's Overview and the sidebar's Captains. Both read the same request.
import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  createLatestReplyReader,
  fullerReply,
  latestReply,
  replyKey,
} from "@tscode/shared/mobile-spaces/latestThreadReply";
import { connectionAtomRuntime } from "../../connection/runtime";
import { useEnvironmentQuery } from "../../state/query";
import { environmentThreadShells } from "../../state/threads";

export { replyKey };
const reader = createLatestReplyReader(
  connectionAtomRuntime,
  environmentThreadShells.quietThreadShellAtom,
);

export function useLatestThreadReply({ environmentId, threadId }: ScopedThreadRef) {
  const query = useEnvironmentQuery(reader.query({ environmentId, threadId }));
  const report = query.data ? latestReply(query.data) : null;
  const saved = useAtomValue(reader.recentReply(replyKey(environmentId, threadId)));
  const reply = report?.reply ? fullerReply(report.reply, saved) : saved;
  return { query, reply, working: report?.working === true };
}
