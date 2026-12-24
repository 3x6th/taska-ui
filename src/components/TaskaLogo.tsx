import { brand } from "../lib/brand";
/** The mark and the name beside it. The landing hands over its own name (src/lib/brand.ts, TAS-611). */
export function TaskaLogo({ compact = false, name = brand().name }: { compact?: boolean; name?: string }) {
  return (
    <div className={`logo ${compact ? "logo-compact" : ""}`}>
      <span className="logo-mark">
        <span />
      </span>
      <span className="logo-text">{name}</span>
    </div>
  );
}
