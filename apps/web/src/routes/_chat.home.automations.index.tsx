import { createFileRoute } from "@tanstack/react-router";
import { AutomationSetup } from "../components/home/automations/AutomationSetup";
import { validateScheduledTasksSearch } from "../components/settings/scheduledTasksSettings.logic";
export const Route = createFileRoute("/_chat/home/automations/")({
  validateSearch: (raw: Record<string, unknown>) => ({
    ...validateScheduledTasksSearch(raw),
    ...(typeof raw.captain === "string" && raw.captain ? { captain: raw.captain } : {}),
    ...(raw.create === true ? { create: true } : {}),
  }),
  component: AutomationSetup,
});
