import { createFileRoute } from "@tanstack/react-router";
import { AutomationRuns } from "../components/home/automations/AutomationRuns";
import { validateScheduledTasksSearch } from "../components/settings/scheduledTasksSettings.logic";
export const Route = createFileRoute("/_chat/home/automations/runs")({
  validateSearch: validateScheduledTasksSearch,
  component: AutomationRuns,
});
