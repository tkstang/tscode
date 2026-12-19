import { createFileRoute } from "@tanstack/react-router";

import { HomeAutomationsPage } from "../components/home/HomePage";

export const Route = createFileRoute("/_chat/home/automations")({
  component: HomeAutomationsPage,
});
