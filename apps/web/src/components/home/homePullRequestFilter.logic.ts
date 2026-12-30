// Custom (tkstang/pull-request-filter): which of Home's open pull requests show, by work or
// personal, by organization or by repository. Pure. See home-pull-requests.md in the docs.
import type { PullRequestGroupRows } from "./homePullRequests.logic";

/**
 * One choice: "all", "work", "personal", an organization as `host/name`, or a repository as
 * `host/name/repository`. Keys are in lower case, as in a pull request's own key.
 */
export type PullRequestShow = string;

export const PULL_REQUEST_SIDES = ["all", "work", "personal"] as const;
export const SIDE_LABEL = { all: "All", work: "Work", personal: "Personal" } as const;

export interface PersonalSides {
  /** The accounts his machines have named, as `host/name`. */
  readonly accounts: ReadonlySet<string>;
  /** What Thomas moved to the other side: true is personal. */
  readonly moved: Readonly<Record<string, boolean>>;
}

/** `host/owner/repository` of a pull request's key. */
export const repositoryKeyOf = (key: string): string => key.slice(0, key.lastIndexOf("#"));

/** `host/owner`. In nested groups the outermost one is the organization. */
export const organizationKeyOf = (key: string): string =>
  repositoryKeyOf(key).split("/").slice(0, 2).join("/");

/** An organization is personal when it is an account of his own, unless he moved it. */
export const isPersonal = (organization: string, { accounts, moved }: PersonalSides): boolean =>
  moved[organization] ?? accounts.has(organization);

export function showsPullRequest(
  key: string,
  show: PullRequestShow,
  sides: PersonalSides,
): boolean {
  if (show === "all") return true;
  if (show === "work" || show === "personal")
    return isPersonal(organizationKeyOf(key), sides) === (show === "personal");
  return organizationKeyOf(key) === show || repositoryKeyOf(key) === show;
}

/** The groups with only the rows that show, and without the ones that have none left. */
export function filterPullRequestGroups(
  groups: ReadonlyArray<PullRequestGroupRows>,
  show: PullRequestShow,
  sides: PersonalSides,
): ReadonlyArray<PullRequestGroupRows> {
  if (show === "all") return groups;
  return groups.flatMap((group) => {
    const rows = group.rows.filter((row) => showsPullRequest(row.item.key, show, sides));
    return rows.length === 0 ? [] : [{ ...group, rows }];
  });
}

interface FilterOption {
  readonly key: string;
  readonly name: string;
  readonly count: number;
}

export interface OrganizationOption extends FilterOption {
  readonly repositories: ReadonlyArray<FilterOption>;
}

const byName = (a: FilterOption, b: FilterOption) => a.name.localeCompare(b.name);

/** `acme`, or `acme (git.example.com)` where it isn't GitHub's own. */
export const withHost = (name: string, key: string): string => {
  const host = key.slice(0, key.indexOf("/"));
  return host === "github.com" ? name : `${name} (${host})`;
};

/** What the menu offers: each organization with open pull requests, and its repositories. */
export function pullRequestOrganizations(
  items: ReadonlyArray<{ readonly key: string; readonly repository: string }>,
): ReadonlyArray<OrganizationOption> {
  const organizations = new Map<
    string,
    { name: string; repositories: Map<string, FilterOption> }
  >();
  for (const { key, repository } of items) {
    const organization = organizationKeyOf(key);
    const [owner = repository, ...rest] = repository.split("/");
    const entry = organizations.get(organization) ?? {
      name: withHost(owner, key),
      repositories: new Map(),
    };
    organizations.set(organization, entry);
    const id = repositoryKeyOf(key);
    const count = (entry.repositories.get(id)?.count ?? 0) + 1;
    entry.repositories.set(id, { key: id, name: rest.join("/") || repository, count });
  }
  return [...organizations]
    .map(([key, { name, repositories }]) => ({
      key,
      name,
      count: [...repositories.values()].reduce((sum, { count }) => sum + count, 0),
      repositories: [...repositories.values()].sort(byName),
    }))
    .sort(byName);
}

/** The name of what shows. Its last pull request can be gone, and then only the key is left. */
export function nameOfShow(
  show: PullRequestShow,
  organizations: ReadonlyArray<OrganizationOption>,
): string {
  if (show === "work" || show === "personal") return SIDE_LABEL[show];
  for (const organization of organizations) {
    if (organization.key === show) return organization.name;
    const repository = organization.repositories.find(({ key }) => key === show);
    if (repository) return `${organization.name}/${repository.name}`;
  }
  return withHost(show.slice(show.indexOf("/") + 1), show);
}
