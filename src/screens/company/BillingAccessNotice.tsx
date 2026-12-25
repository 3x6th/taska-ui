import { useEffect, useLayoutEffect, useRef } from "react";
import { ErrorNote } from "../../components/ErrorNote";
import { zoneHeading } from "./companyZone";

export const BILLING_ACCESS_HIDDEN = "Billing is hidden because access could not be confirmed. Check access to try again.";
export function BillingAccessNotice({ checking, onCheck, requestId }: { checking: boolean; onCheck: () => void; requestId: string | null }) {
  const note = useRef<HTMLDivElement>(null);
  useEffect(() => { note.current?.focus(); }, []);
  // Answered while focus was in here: the page's heading takes it, not the document.
  useLayoutEffect(() => {
    const node = note.current;
    return () => { if (node?.contains(document.activeElement)) zoneHeading()?.focus(); };
  }, []);
  return <div className="settings-plane"><div className="settings-column company-billing"><div className="company-plan-failure" ref={note} tabIndex={-1}>
    <ErrorNote live="alert" requestId={requestId}>{BILLING_ACCESS_HIDDEN}</ErrorNote>
    <button aria-disabled={checking || undefined} className="secondary-button compact-button company-plan-retry" onClick={() => { if (!checking) onCheck(); }} type="button">Check access</button>
    <span className="visually-hidden" role="status">{checking ? "Checking Billing access…" : ""}</span>
  </div></div></div>;
}
