// custom: one lazily loaded picker for rows, tiles and thread headers (tkstang/thread-icons)
import { lazy, Suspense } from "react";
import { create } from "zustand";
import { DialogWindow } from "../DialogWindow";
import { refuseIconEdit } from "./store";

const Picker = lazy(() => import("./ThreadIconDialog"));
export interface IconRequest {
  readonly key: string;
  readonly title: string;
}
const usePicker = create<{ request: IconRequest | null }>(() => ({ request: null }));
export function openThreadIcon(key: string, title: string) {
  if (!refuseIconEdit()) usePicker.setState({ request: { key, title } });
}

export function ThreadIconDialogHost() {
  const request = usePicker((s) => s.request);
  if (!request) return null;
  const close = () => {
    if (usePicker.getState().request === request) usePicker.setState({ request: null });
  };
  return (
    <DialogWindow key={request.key} onWindowClosed={close}>
      <Suspense fallback={null}>
        <Picker thread={request} close={close} />
      </Suspense>
    </DialogWindow>
  );
}
