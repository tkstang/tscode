// Custom (tkstang/metas-panels): Settings → TS Code → Metas.
import { createFileRoute } from "@tanstack/react-router";
import { MetasSettingsPanel } from "../components/metas/MetasSettingsPanel";

export const Route = createFileRoute("/_chat/settings/metas")({
  component: MetasSettingsPanel,
});
