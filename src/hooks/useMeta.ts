import { useQuery } from "@tanstack/react-query";
import { taskaApi } from "../api/client";
import type { EnumDictionaries } from "../domain/types";
import { META_QUERY_KEY, metaQueryOptionsFor } from "../lib/metaQuery";

export { META_QUERY_KEY };

/** `GET /meta` through the product's client — the rules are `metaQueryOptionsFor`'s (src/lib/metaQuery.ts). */
export const metaQueryOptions = metaQueryOptionsFor(taskaApi);

/** The dictionaries, or `undefined` while they are on the way or after they failed. */
export const useMeta = (): EnumDictionaries | undefined => useQuery(metaQueryOptions).data;
