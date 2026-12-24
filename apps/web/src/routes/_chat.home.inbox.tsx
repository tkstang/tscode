import { createFileRoute } from "@tanstack/react-router";

import { HomeInboxPage } from "../components/home/HomeInbox";

export const Route = createFileRoute("/_chat/home/inbox")({
  component: HomeInboxPage,
});
