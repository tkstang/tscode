import { createFileRoute } from "@tanstack/react-router";
import { HomeAutomationRuns } from "../components/home/HomePage";
export const Route = createFileRoute("/_chat/home/automations/runs")({
  component: HomeAutomationRuns,
});
