/**
 * The cache key of `GET /project-stats` (TAS-202): the counts and faces of every
 * project card on `/projects`, one entry for the whole grid. A member write
 * invalidates it, a create invalidates it, an archive filters its entry out.
 *
 * Its own module, without `api/client`, so `invalidatePeopleNames` can name it
 * from Taska Admin's Users section (TAS-526); `boardQuery` re-exports it.
 */
export const PROJECT_STATS_KEY = ["project-stats"] as const;
