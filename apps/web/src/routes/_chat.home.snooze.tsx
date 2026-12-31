import { createFileRoute } from "@tanstack/react-router";

import { HomeSnoozePage } from "../components/home/snooze/HomeSnoozePage";

export const Route = createFileRoute("/_chat/home/snooze")({
  component: HomeSnoozePage,
});
