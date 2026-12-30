import { createFileRoute } from "@tanstack/react-router";

import { HomeStartPage } from "../components/home/HomeStart";

export const Route = createFileRoute("/_chat/home/")({
  component: HomeStartPage,
});
