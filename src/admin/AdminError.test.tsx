import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../api/rest/RestTaskaApi";
import { AdminError, ADMIN_SCOPE_DENIED_TEXT } from "./AdminError";

describe("AdminError (TAS-592, DESIGN.md §4.59 R12)", () => {
  it("words 403 ADMIN_SCOPE_DENIED as a refusal of platform access, with the id and not the code", () => {
    const error = new ApiError("ADMIN_SCOPE_DENIED", "PERMISSION_DENIED", 403, "req-scope", undefined, { code: "ADMIN_SCOPE_DENIED" });
    render(<AdminError error={error} onRetry={() => undefined} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(ADMIN_SCOPE_DENIED_TEXT);
    expect(alert).not.toHaveTextContent("ADMIN_SCOPE_DENIED");
    expect(alert).not.toHaveTextContent(/table is not one it will serve/);
    expect(screen.getByRole("button", { name: /Copy request id req-scope/ })).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("keeps the plain refusal for any other 403", () => {
    render(<AdminError error={new ApiError("Forbidden", "PERMISSION_DENIED", 403)} onRetry={() => undefined} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/table is not one it will serve/);
    expect(screen.getByRole("alert")).toHaveTextContent("Forbidden");
  });
});
