import { KeyRound, Link2, LockKeyhole, Palette, UserRound } from "lucide-react";
import type { AreaSection } from "../../components/SectionArea";
import type { Theme } from "../../hooks/useTheme";

/**
 * The sections of Settings (TAS-380, DESIGN.md §5.9). One list feeds the rail
 * and the heading; the routes in `App` name the same three paths. Access
 * tokens (TAS-412) sits second, beside the profile it belongs with.
 */
export const settingsSections: readonly AreaSection[] = [
  { id: "profile", label: "My profile", path: "/settings/profile", icon: UserRound },
  { id: "tokens", label: "Access tokens", path: "/settings/tokens", icon: KeyRound },
  { id: "connected-apps", label: "Connected apps", path: "/settings/connected-apps", icon: Link2 },
  { id: "appearance", label: "Appearance", path: "/settings/appearance", icon: Palette },
];

/**
 * The B2B build's «Account» (TAS-527, art-director B1): the email and the
 * password that sign the reader in to every company — a personal section,
 * second in the rail after My profile, for every role, never in the company's
 * own zone (TAS-522). Without the flag it is not drawn and its route does not
 * exist.
 */
export const accountSettingsSection: AreaSection = { id: "account", label: "Account", path: "/settings/account", icon: LockKeyhole };

/** The personal sections of the build: today's, or the B2B build's with «Account» second. */
export function personalSettingsSections(companies: boolean): readonly AreaSection[] {
  return companies ? [settingsSections[0], accountSettingsSection, ...settingsSections.slice(1)] : settingsSections;
}

/** The section a path inside `/settings` belongs to, or `undefined` for `/settings` itself. */
export function settingsSectionForPath(pathname: string, sections: readonly AreaSection[] = settingsSections): AreaSection | undefined {
  return sections.find((section) => pathname === section.path || pathname.startsWith(`${section.path}/`));
}

/**
 * What the area hands its sections through the outlet: the app's one theme
 * state, which Appearance shares with the top bar's toggle (§4.17).
 */
export interface SettingsOutletContext {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}
