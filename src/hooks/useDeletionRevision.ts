import { useEffect, useState } from "react";
import { TENANT_DELETION_CHANGED, TENANT_DELETION_PREFIX } from "../lib/tenantDeletion";

export function useDeletionRevision() {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === null || event.key.startsWith(TENANT_DELETION_PREFIX)) setRevision(value => value + 1); };
    const sameTab = () => setRevision(value => value + 1);
    window.addEventListener("storage", changed);
    window.addEventListener(TENANT_DELETION_CHANGED, sameTab);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener(TENANT_DELETION_CHANGED, sameTab);
    };
  }, []);
  return revision;
}
