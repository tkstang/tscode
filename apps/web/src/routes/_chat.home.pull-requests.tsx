import { createFileRoute } from "@tanstack/react-router";

import { HomePullRequestsPage } from "../components/home/HomePullRequests";

export const Route = createFileRoute("/_chat/home/pull-requests")({
  component: HomePullRequestsPage,
});
