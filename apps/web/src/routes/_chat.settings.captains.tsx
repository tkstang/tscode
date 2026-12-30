import { createFileRoute } from "@tanstack/react-router";
import { CaptainsSettingsPanel } from "../components/settings/CaptainsSettingsPanel";

export const Route = createFileRoute("/_chat/settings/captains")({
  component: CaptainsSettingsPanel,
});
