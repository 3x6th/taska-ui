import type { Query, QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { taskaApi } from "../api/client";
import { dropDeletionSummary } from "../lib/projectDeletionSummaries";
import { PROJECT_STATS_KEY } from "../lib/projectStatsKey";
import { ProjectDeletionStore } from "../lib/projectDeletions";
import { companyTenantKey } from "../screens/company/companyGeneral";
import { COMPANY_QUOTAS_KEY } from "../screens/company/companyMembersQuery";

/*
 * The company's record of its tab's deletions (TAS-531, DESIGN.md §4.53 R7),
 * made by `CompanyGate` once per company it holds and kept above the session's
 * query client — a re-selected session gets a new client, the record stays.
 * What each moment does to the caches (R6, api-contract-guard §2 «Caches»):
 *
 * - the 202: `["projects"]` and the stats read again, so the card leaves when
 *   the server's list says so (B2: never `setQueryData`); the project's own
 *   reads — context, board, issues, panels, members, workflows, work log, its
 *   counter, the issues read by key — are forgotten without a read, each as
 *   soon as nothing on screen holds it (the board is still mounted in the frame
 *   of a 202 from it, and a query removed under its observer is read again);
 * - `SUCCEEDED`: the company's usage, its state, the list and the stats read
 *   again — the usage is never lowered on the client;
 * - `FAILED`: the list read again.
 *
 * At either end the deletion's summary from the list's last answer goes at
 * once (TAS-592, §4.59 R9: `dropDeletionSummary`).
 */

/** A query of the project being deleted: its id second in the key, or an issue read by a key of its prefix. */
function ofProject(query: Query, projectId: string, projectKey: string): boolean {
  const [first, second] = query.queryKey;
  if (second === projectId) return true;
  return first === "issue-by-key" && typeof second === "string" && second.toUpperCase().startsWith(`${projectKey.toUpperCase()}-`);
}

/**
 * The project's reads forgotten: those nothing holds at once, the others the
 * moment their last holder lets go. Answers the unsubscribe of the second half.
 */
function forgetProject(client: QueryClient, projectId: string, projectKey: string): () => void {
  client.removeQueries({ predicate: (query) => ofProject(query, projectId, projectKey) && query.getObserversCount() === 0 });
  return client.getQueryCache().subscribe((event) => {
    if (event.type !== "observerRemoved" || event.query.getObserversCount() > 0) return;
    if (ofProject(event.query, projectId, projectKey)) client.removeQueries({ queryKey: event.query.queryKey, exact: true });
  });
}

/** The record and what it needs beside the store: the client of the moment, and the forgetting to stop. */
function createRecord(companyId: string, initialClient: QueryClient) {
  let client = initialClient;
  let forgetting: Array<() => void> = [];
  const store = new ProjectDeletionStore({
    read: (operationId) => taskaApi.getTenantOperation(companyId, operationId),
    accepted: (deletion) => {
      void client.invalidateQueries({ queryKey: ["projects"] });
      void client.invalidateQueries({ queryKey: PROJECT_STATS_KEY });
      forgetting.push(forgetProject(client, deletion.projectId, deletion.projectKey));
    },
    succeeded: (deletion) => {
      dropDeletionSummary(client, deletion.projectId);
      for (const queryKey of [COMPANY_QUOTAS_KEY, companyTenantKey(companyId), ["projects"], PROJECT_STATS_KEY]) {
        void client.invalidateQueries({ queryKey });
      }
    },
    failed: (deletion) => {
      dropDeletionSummary(client, deletion.projectId);
      void client.invalidateQueries({ queryKey: ["projects"] });
    },
  });
  return {
    store,
    setClient: (next: QueryClient) => {
      client = next;
    },
    stopForgetting: () => {
      for (const off of forgetting) off();
      forgetting = [];
    },
  };
}

/** `CompanyGate`'s record for `companyId`, its caches the ones of `client` as it is now. */
export function useProjectDeletionRecord(companyId: string, client: QueryClient): ProjectDeletionStore {
  const [record] = useState(() => createRecord(companyId, client));
  useEffect(() => record.setClient(client), [record, client]);
  useEffect(() => {
    record.store.attach();
    return () => {
      record.store.detach();
      record.stopForgetting();
    };
  }, [record]);
  return record.store;
}
