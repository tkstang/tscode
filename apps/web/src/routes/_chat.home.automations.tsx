import { createFileRoute } from "@tanstack/react-router";
import { AutomationsPage } from "../components/home/automations/AutomationsPage";
export const Route = createFileRoute("/_chat/home/automations")({ component: AutomationsPage });
