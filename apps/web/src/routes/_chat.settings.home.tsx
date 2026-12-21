// Custom (tkstang/home-reader): Settings → Custom T3 → Home.
import { createFileRoute } from "@tanstack/react-router";
import { HomeSettingsPanel } from "../components/settings/HomeSettingsPanel";

export const Route = createFileRoute("/_chat/settings/home")({
  component: HomeSettingsPanel,
});
