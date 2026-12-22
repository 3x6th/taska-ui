import { describe, expect, it } from "vitest";
import { availableAdminSections, sectionForPath } from "./sections";
describe("Integration grants routing mode", () => {
  it("keeps classic sections unchanged, and Audit last in both modes", () => {
    expect(availableAdminSections(false).map(section => section.label)).toEqual(["Data", "Events", "Users", "Audit"]);
    expect(availableAdminSections(true).map(section => section.label)).toEqual(["Data", "Events", "Users", "Accounts", "Companies", "Flags", "Plans", "Integration grants", "Finance", "Audit"]);
    expect(sectionForPath("/integration-grants", availableAdminSections(false))).toBeUndefined();
    expect(sectionForPath("/integration-grants", availableAdminSections(true))?.readOnly).toBe(false);
    expect(sectionForPath("/finance", availableAdminSections(false))).toBeUndefined();
    expect(sectionForPath("/finance", availableAdminSections(true))?.readOnly).toBe(false);
  });
});
