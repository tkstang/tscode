/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { Link, Outlet, useNavigate } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { Button } from "../../ui/button";
import { useHome } from "../HomePage";
import { HomeSubnav } from "../HomeSubnav";

export function AutomationsPage() {
  const { automationHosts } = useHome();
  const navigate = useNavigate();
  return (
    <>
      <HomeSubnav
        label="Automations"
        action={
          <Button
            size="sm"
            disabled={!automationHosts.some((host) => host.canOperate)}
            onClick={() => void navigate({ to: "/home/automations", search: { create: true } })}
          >
            <PlusIcon />
            <span className="max-[20rem]:sr-only">New automation</span>
          </Button>
        }
      >
        <Link to="/home/automations" activeOptions={{ exact: true, includeSearch: false }}>
          Set up
        </Link>
        <Link to="/home/automations/runs">Runs</Link>
      </HomeSubnav>
      <Outlet />
    </>
  );
}
