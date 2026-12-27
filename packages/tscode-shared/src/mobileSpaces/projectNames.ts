import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { isSubfolderOfRepositoryGroup } from "@t3tools/client-runtime/state/project-grouping";

/**
 * Custom (tkstang/home-hidden): the names the sidebar shows a project under, which project hide
 * rules test: its folder's display name (else its title) and, for a subfolder of a repository
 * folder, also its own title, which its thread rows show. The sidebar and Home both use it.
 */
export function sidebarProjectNamesOf(
  groups: ReadonlyArray<{
    readonly projectKey: string;
    readonly displayName: string;
    readonly memberProjectRefs: ReadonlyArray<{
      readonly environmentId: string;
      readonly projectId: string;
    }>;
  }>,
  projects: ReadonlyArray<
    Pick<
      EnvironmentProject,
      "environmentId" | "id" | "title" | "repositoryIdentity" | "workspaceRoot"
    >
  >,
): (thread: {
  readonly environmentId: string;
  readonly projectId: string;
}) => ReadonlyArray<string> {
  const byKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );
  const names = new Map<string, ReadonlyArray<string>>();
  for (const [key, project] of byKey) names.set(key, [project.title]);
  for (const group of groups) {
    for (const ref of group.memberProjectRefs) {
      const key = `${ref.environmentId}:${ref.projectId}`;
      const project = byKey.get(key);
      names.set(
        key,
        project && isSubfolderOfRepositoryGroup(group.projectKey, project)
          ? [group.displayName, project.title]
          : [group.displayName],
      );
    }
  }
  return (thread) => names.get(`${thread.environmentId}:${thread.projectId}`) ?? [];
}
