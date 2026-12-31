/**
 * Which layout the call shows. `chosen` is the layout you picked for ordinary
 * conversation and is remembered; while someone presents, the call shows
 * Presentation unless you pick something else, and that pick (`override`)
 * lasts until the presenting ends. Nothing is switched by hand when sharing
 * starts or stops, so repeated or late updates from Stream can't undo a pick.
 */
export type LayoutId = "gallery" | "stage" | "filmstrip" | "sidebyside" | "speaker" | "presentation" | "spotlight" | "compact";

export type LayoutState = { chosen: LayoutId; override: LayoutId | null; sharing: boolean };
export type LayoutAction = { type: "pick"; layout: LayoutId } | { type: "sharing"; on: boolean };

export function layoutReducer(s: LayoutState, a: LayoutAction): LayoutState {
  if (a.type === "pick") return s.sharing ? { ...s, override: a.layout } : { ...s, chosen: a.layout };
  if (a.on === s.sharing) return s;
  return { ...s, sharing: a.on, override: null };
}

export const shownLayout = (s: LayoutState): LayoutId => (s.sharing ? (s.override ?? "presentation") : s.chosen);

/**
 * The shared screen that gets the main area when several people present: the
 * one you selected, for as long as it lasts, otherwise the newest. `order`
 * is the sharers' session ids in the order they started.
 */
export function mainShare(order: string[], selected: string | null): string | null {
  if (selected && order.includes(selected)) return selected;
  return order[order.length - 1] ?? null;
}

/** Keeps the order in which people started sharing across updates. */
export function shareOrder(prev: string[], now: string[]): string[] {
  const next = [...prev.filter((id) => now.includes(id)), ...now.filter((id) => !prev.includes(id))];
  return next.length === prev.length && next.every((id, i) => id === prev[i]) ? prev : next;
}
