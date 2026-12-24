import { afterEach, expect, it, vi } from "vitest";
import { keepManagementRefusalVisible } from "./managementRefusalVisibility";

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function fixture(withField = false) {
  const modal = document.createElement("section"); modal.className = "modal";
  const body = document.createElement("div"); body.className = "modal-body";
  const form = document.createElement("div");
  const field = document.createElement("input");
  const note = document.createElement("div");
  form.append(field, note); body.append(form); modal.append(body); document.body.append(modal);
  let noteHeight = 100;
  let resize!: () => void;
  let frame!: FrameRequestCallback;
  const disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe = vi.fn(); disconnect = disconnect;
  });
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { frame = callback; return 1; });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const rect = (top: number, height: number) => ({ top, bottom: top + height, height } as DOMRect);
  Object.defineProperties(body, { clientHeight: { value: 300 }, offsetHeight: { value: 300 } });
  vi.spyOn(body, "getBoundingClientRect").mockImplementation(() => rect(100, 300));
  vi.spyOn(note, "getBoundingClientRect").mockImplementation(() => rect(500 - body.scrollTop, noteHeight));
  vi.spyOn(field, "getBoundingClientRect").mockImplementation(() => rect(430 - body.scrollTop, 40));
  field.focus();
  const stop = keepManagementRefusalVisible(note, withField ? field : undefined);
  return { modal, body, note, field, stop, disconnect, reflow(height: number) { noteHeight = height; resize(); frame(0); } };
}
it("centers the whole refusal again after a late extra line instead of leaving it on the footer", () => {
  const f = fixture();
  expect(f.body.scrollTop).toBe(300);
  f.reflow(180);
  expect(f.note.getBoundingClientRect().top).toBe(160);
  expect(f.note.getBoundingClientRect().bottom).toBe(340);
  f.stop();
});
it("keeps the active field and refusal inside the body with a margin when both fit", () => {
  const f = fixture(true);
  f.reflow(180);
  expect(f.field).toHaveFocus();
  expect(f.field.getBoundingClientRect().top).toBe(112);
  expect(f.note.getBoundingClientRect().bottom).toBeLessThanOrEqual(388);
  f.reflow(350);
  expect(f.field.getBoundingClientRect().top).toBeGreaterThanOrEqual(112);
  expect(f.field.getBoundingClientRect().bottom).toBeLessThanOrEqual(388);
  expect(f.field).toHaveFocus();
  f.stop();
});
it("stops automatic repositioning after manual interaction and on cleanup", () => {
  const f = fixture();
  f.modal.dispatchEvent(new WheelEvent("wheel"));
  const before = f.body.scrollTop;
  f.reflow(180);
  expect(f.body.scrollTop).toBe(before);
  expect(f.disconnect).toHaveBeenCalled();
  f.stop();
});
