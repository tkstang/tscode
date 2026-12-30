/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/pull-request-filter): the row above Home's pull requests that chooses which show.
import { sourceControlEnvironment } from "../../state/sourceControl";
import { useEnvironmentQuery } from "../../state/query";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ChevronDownIcon } from "lucide-react";
import { useEffect } from "react";

import { Button, InlineButton } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItemDetail,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  moveOrganization,
  rememberAccounts,
  showPullRequests,
  usePullRequestFilter,
} from "./homePullRequestFilter";
import {
  isPersonal,
  nameOfShow,
  type OrganizationOption,
  type PersonalSides,
  PULL_REQUEST_SIDES,
  SIDE_LABEL,
  type PullRequestShow,
  showsPullRequest,
} from "./homePullRequestFilter.logic";

export function PullRequestFilterBar(props: {
  readonly keys: ReadonlyArray<string>;
  readonly organizations: ReadonlyArray<OrganizationOption>;
  readonly show: PullRequestShow;
  readonly sides: PersonalSides;
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly hidden: number;
  /** Of the hidden ones, those in Needs you. */
  readonly hiddenNeeds: number;
}) {
  const { keys, organizations, show, sides, hidden, hiddenNeeds } = props;
  const asked = usePullRequestFilter((state) => state.asked);
  const unasked = props.environmentIds.filter((id) => !asked.has(id));
  // Before any account is known, every organization would count as work.
  const canTell = sides.accounts.size > 0 || Object.keys(sides.moved).length > 0;
  const isSide = PULL_REQUEST_SIDES.some((side) => side === show);
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2"
      data-custom="home-pull-request-filter"
    >
      {unasked.map((environmentId) => (
        <AccountReader key={environmentId} environmentId={environmentId} />
      ))}
      <ToggleGroup
        aria-label="Show pull requests"
        value={[show]}
        onValueChange={([next]) => {
          // Pressing the chosen one again keeps it.
          if (next !== undefined) showPullRequests(next);
        }}
      >
        {PULL_REQUEST_SIDES.map((side) => {
          const count =
            side === "all" || canTell
              ? keys.filter((key) => showsPullRequest(key, side, sides)).length
              : null;
          return (
            <Toggle
              key={side}
              value={side}
              disabled={count === null && show !== side}
              aria-label={[SIDE_LABEL[side], count].filter((part) => part !== null).join(", ")}
            >
              {SIDE_LABEL[side]}
              <span className="text-muted-foreground tabular-nums">{count}</span>
            </Toggle>
          );
        })}
      </ToggleGroup>
      <Menu>
        <MenuTrigger
          render={<Button variant={isSide ? "ghost" : "outline"} size="compact" />}
          aria-label={isSide ? undefined : `Organization: ${nameOfShow(show, organizations)}`}
        >
          <span className="max-w-64 truncate">
            {isSide ? "Organization" : nameOfShow(show, organizations)}
          </span>
          <ChevronDownIcon />
        </MenuTrigger>
        <MenuPopup align="start">
          <MenuRadioGroup value={show} onValueChange={(value: string) => showPullRequests(value)}>
            {organizations.map((organization) => (
              <MenuGroup key={organization.key}>
                <MenuRadioItem value={organization.key} closeOnClick>
                  <span className="flex w-full items-center font-medium">
                    {organization.name}
                    <MenuItemDetail>{organization.count}</MenuItemDetail>
                  </span>
                </MenuRadioItem>
                {organization.repositories.map((repository) => (
                  <MenuRadioItem key={repository.key} value={repository.key} closeOnClick>
                    <span className="flex w-full items-center ps-3">
                      {repository.name}
                      <MenuItemDetail>{repository.count}</MenuItemDetail>
                    </span>
                  </MenuRadioItem>
                ))}
              </MenuGroup>
            ))}
          </MenuRadioGroup>
          <MenuSeparator />
          <MenuSub>
            <MenuSubTrigger>Personal organizations</MenuSubTrigger>
            <MenuSubPopup>
              <MenuGroup>
                <MenuGroupLabel>The rest count as work</MenuGroupLabel>
                {organizations.map(({ key, name }) => (
                  <MenuCheckboxItem
                    key={key}
                    checked={isPersonal(key, sides)}
                    closeOnClick={false}
                    onCheckedChange={(checked) => moveOrganization(key, checked)}
                  >
                    {name}
                  </MenuCheckboxItem>
                ))}
              </MenuGroup>
            </MenuSubPopup>
          </MenuSub>
        </MenuPopup>
      </Menu>
      <p role="status" className="text-xs text-muted-foreground">
        {hidden > 0 ? (
          <>
            {hidden} hidden{hiddenNeeds > 0 ? `, ${hiddenNeeds} in Needs you` : ""}.{" "}
            <InlineButton onClick={() => showPullRequests("all")}>Show all</InlineButton>
          </>
        ) : !canTell && unasked.length === 0 ? (
          "T3 found no GitHub account of yours. Pick your personal organizations in the menu."
        ) : null}
      </p>
    </div>
  );
}

/** Asks one machine, once per window, which accounts it is signed in to. */
function AccountReader({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const query = useEnvironmentQuery(
    sourceControlEnvironment.discovery({ environmentId, input: {} }),
  );
  const answered = !query.isPending && (query.data !== null || query.error !== null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the machine's answer is remembered on this device, so the next visit needn't wait for it
  useEffect(() => {
    if (answered) rememberAccounts(environmentId, query.data);
  }, [answered, environmentId, query.data]);
  return null;
}
