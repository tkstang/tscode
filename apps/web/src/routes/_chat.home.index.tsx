import { createFileRoute } from "@tanstack/react-router";

import { HomeOverviewPage } from "../components/home/HomeOverview";

export const Route = createFileRoute("/_chat/home/")({
  component: HomeOverviewPage,
});
