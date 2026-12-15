import { queryOptions, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { taskaApi } from "../api/client";
import type { ProjectDeletionSummary } from "../api/projectList";

/*
 * `GET /projects`' `deletions` (TAS-592, DESIGN.md §4.59 R9): the company's
 * unfinished permanent deletions, which the server shows to their initiator
 * and to the company's admins. They come with the list, in the same request:
 * `["projects"]` stays the projects (every optimistic write there is a
 * `Project[]`), and the list's read leaves the deletions under their own key,
 * which nothing reads on its own.
 */

export const PROJECT_DELETION_SUMMARIES_KEY = ["project-deletion-summaries"] as const;

const NONE: readonly ProjectDeletionSummary[] = [];

/** `["projects"]` read with its deletions: the projects answered, the deletions left beside them. */
export function projectsQueryOptions(client: QueryClient) {
  return queryOptions({
    queryKey: ["projects"],
    queryFn: async () => {
      const list = await taskaApi.listProjectsWithDeletions();
      client.setQueryData(PROJECT_DELETION_SUMMARIES_KEY, list.deletions);
      return list.items;
    },
  });
}

/** The deletions the last list read answered; none before one has. Never a request of its own. */
export function useProjectDeletionSummaries(): readonly ProjectDeletionSummary[] {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: PROJECT_DELETION_SUMMARIES_KEY,
    queryFn: () => client.getQueryData<ProjectDeletionSummary[]>(PROJECT_DELETION_SUMMARIES_KEY) ?? [],
    enabled: false,
    staleTime: Infinity,
  });
  return query.data ?? NONE;
}

/**
 * The tab's own deletion ended (`SUCCEEDED` or `FAILED`): its summary goes at
 * once, so the list's earlier answer never draws «Deleting {key}…» between the
 * tab's line leaving and the list being read again.
 */
export function dropDeletionSummary(client: QueryClient, projectId: string): void {
  client.setQueryData<ProjectDeletionSummary[]>(PROJECT_DELETION_SUMMARIES_KEY, (current) =>
    current?.filter((item) => item.projectId !== projectId),
  );
}
