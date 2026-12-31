import { describe, expect, it } from "vitest";

import { layoutReducer, mainShare, shareOrder, shownLayout, type LayoutAction, type LayoutState } from "./call-layout";

const start = (over: Partial<LayoutState> = {}): LayoutState => ({ chosen: "speaker", override: null, sharing: false, ...over });
const after = (s: LayoutState, ...a: LayoutAction[]) => a.reduce(layoutReducer, s);
const on: LayoutAction = { type: "sharing", on: true };
const off: LayoutAction = { type: "sharing", on: false };
const pick = (layout: LayoutState["chosen"]): LayoutAction => ({ type: "pick", layout });

describe("the layout while someone presents", () => {
  it("switches to Presentation and back to what you had", () => {
    expect(shownLayout(after(start(), on))).toBe("presentation");
    expect(shownLayout(after(start(), on, off))).toBe("speaker");
  });
  it("is Presentation from the start when you join during one", () => {
    expect(shownLayout(start({ sharing: true }))).toBe("presentation");
  });
  it("respects another pick, however many updates repeat that sharing is on", () => {
    const s = after(start(), on, pick("gallery"), on, on, on);
    expect(shownLayout(s)).toBe("gallery");
    expect(shownLayout(after(s, off))).toBe("speaker");
    expect(shownLayout(after(s, off, on))).toBe("presentation"); // the next presentation starts fresh
  });
  it("a repeated update changes nothing at all", () => {
    const s = after(start(), on, pick("gallery"));
    expect(layoutReducer(s, on)).toBe(s);
  });
  it("picks made with nobody presenting are the ones that stay", () => {
    expect(shownLayout(after(start(), pick("compact"), on, off))).toBe("compact");
  });
});

describe("several people presenting", () => {
  it("shows the newest, or the one you chose until it ends", () => {
    let order = shareOrder([], ["a"]);
    order = shareOrder(order, ["b", "a"]);
    expect(order).toEqual(["a", "b"]);
    expect(mainShare(order, null)).toBe("b");
    expect(mainShare(order, "a")).toBe("a");
    expect(mainShare(shareOrder(order, ["b"]), "a")).toBe("b");
    expect(mainShare([], "a")).toBeNull();
    expect(shareOrder(order, ["b", "a"])).toBe(order);
  });
});
