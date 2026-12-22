import { createFileRoute } from "@tanstack/react-router";

import { HomePullRequestsPage } from "../components/home/HomePage";

export const Route = createFileRoute("/_chat/home/pull-requests")({
  component: HomePullRequestsPage,
});
