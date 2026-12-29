import { create } from "zustand";
import { createBulkSendStore, initialBulkSend } from "@tscode/shared/mobile-spaces/bulkSendStore";

export { dueThreadKeys, SEND_TIMEOUT_MS } from "@tscode/shared/mobile-spaces/bulkSendStore";
export const useBulkSendStore = create(() => initialBulkSend);
export const {
  openBulkSend,
  reopenBulkSend,
  closeBulkSend,
  editBulkSend,
  pickBulkSkill,
  leaveOutOfBulkSend,
  startBulkSendOver,
  runBulkSend,
} = createBulkSendStore(useBulkSendStore.getState, useBulkSendStore.setState);
