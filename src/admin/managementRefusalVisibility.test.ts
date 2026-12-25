import { afterEach, expect, it, vi } from "vitest";
import { keepManagementRefusalVisible } from "./managementRefusalVisibility";

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function fixture(withField = false, geometry: { viewportTop?: number; viewportHeight?: number; noteHeight?: number } = {}) {
  const modal = document.createElement("section"); modal.className = "modal";
  const body = document.createElement("div"); body.className = "modal-body";
  const form = document.createElement("div");
  const field = document.createElement("input");
  const note = document.createElement("div");
  form.append(field, note); body.append(form); modal.append(body); document.body.append(modal);
  let noteHeight = geometry.noteHeight ?? 100;
  const viewportTop = geometry.viewportTop ?? 100;
  const viewportHeight = geometry.viewportHeight ?? 300;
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
  Object.defineProperties(body, { clientHeight: { value: viewportHeight }, offsetHeight: { value: viewportHeight } });
  vi.spyOn(body, "getBoundingClientRect").mockImplementation(() => rect(viewportTop, viewportHeight));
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
it("reduces the reserve for a 460.78px field and note inside a 468px viewport", () => {
  const f = fixture(true, { viewportTop: 147, viewportHeight: 468, noteHeight: 390.78 });
  const field = f.field.getBoundingClientRect();
  const note = f.note.getBoundingClientRect();
  expect(note.bottom - field.top).toBeCloseTo(460.78);
  expect(field.top).toBeCloseTo(150.61);
  expect(note.bottom).toBeCloseTo(611.39);
  expect(field.top).toBeGreaterThanOrEqual(147);
  expect(note.bottom).toBeLessThanOrEqual(615);
  expect(f.field).toHaveFocus();
  f.stop();
});
it("uses no reserve when the pair fills the viewport exactly", () => {
  const f = fixture(true, { viewportTop: 147, viewportHeight: 468, noteHeight: 398 });
  expect(f.field.getBoundingClientRect().top).toBe(147);
  expect(f.note.getBoundingClientRect().bottom).toBe(615);
  expect(f.field).toHaveFocus();
  f.stop();
});
it("keeps the field's normal reserve when the pair exceeds the real viewport", () => {
  const f = fixture(true, { viewportTop: 147, viewportHeight: 468, noteHeight: 398.01 });
  expect(f.field.getBoundingClientRect().top).toBe(159);
  expect(f.field.getBoundingClientRect().bottom).toBeLessThanOrEqual(603);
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
