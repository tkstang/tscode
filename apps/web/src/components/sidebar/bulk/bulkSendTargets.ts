import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentPresentations } from "~/state/presentation";
import { environmentProjects } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { environmentSession } from "~/state/session";
import { environmentThreadShells, threadEnvironment } from "~/state/threads";
import { newMessageId } from "~/lib/utils";
import { createBulkSendTargets } from "@tscode/shared/mobile-spaces/bulkSendTargets";
import * as store from "./bulkSendStore";
export { type BulkSendTarget, bulkSendRows } from "@tscode/shared/mobile-spaces/bulkSendTargets";
export const { bulkSendTargetsAtom, sendBulkMessage } = createBulkSendTargets({
  environmentPresentations,
  environmentProjects,
  serverEnvironment,
  environmentSession,
  environmentThreadShells,
  threadEnvironment,
  appAtomRegistry,
  newMessageId,
  store,
  getMessage: store.useBulkSendStore.getState,
});
