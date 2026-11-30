// Prototype 5.3 Kanban: a card's copy that flies over the board (the AI's stack, a card leaving to a column that is not shown).
import { animateAtlas } from "../../../../motion/aiMotion";

/** A place in a layer's own coordinates (they hold while the page scrolls). */
export interface Spot { readonly left: number; readonly top: number }
export interface Flyer { readonly element: HTMLElement; readonly from: Spot & { readonly width: number; readonly height: number }; x: number; y: number }

/** Where a rect of the viewport is in `layer`. */
export function spotIn(layer: HTMLElement, rect: Spot): Spot {
  const box = layer.getBoundingClientRect();
  return { left: rect.left - box.left, top: rect.top - box.top };
}

/** A copy of `card` laid over its place in `layer` (an absolutely placed, pointer-less layer over the board). */
export function flyerOf(card: HTMLElement, layer: HTMLElement): Flyer {
  const rect = card.getBoundingClientRect(), from = { ...spotIn(layer, rect), width: rect.width, height: rect.height };
  const element = card.cloneNode(true) as HTMLElement;
  element.removeAttribute("data-kb-key");
  // A picture only: its buttons take no focus and no click.
  element.inert = true;
  element.classList.remove("is-held", "is-dragging", "is-changed", "is-selected");
  Object.assign(element.style, { position: "absolute", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, margin: "0", visibility: "visible" });
  layer.append(element);
  return { element, from, x: 0, y: 0 };
}

/** Moves a flyer from where it is to (x, y) relative to its first place; resolves when it is there. */
export function flyTo(flyer: Flyer, x: number, y: number, options: { duration: number; easing?: string; delay?: number }, extra: Keyframe = {}): Promise<void> {
  const frames = [{ translate: `${flyer.x}px ${flyer.y}px` }, { translate: `${x}px ${y}px`, ...extra }];
  flyer.x = x; flyer.y = y;
  const animation = animateAtlas(flyer.element, frames, { ...options, fill: "forwards" });
  return animation ? animation.finished.then(() => undefined, () => undefined) : Promise.resolve();
}

/** The translation that brings a flyer's middle to the middle of a rect of the viewport (a column's tab it shrinks into). */
export function offsetToMiddle(flyer: Flyer, layer: HTMLElement, rect: DOMRect) {
  const spot = spotIn(layer, rect);
  return { x: spot.left + rect.width / 2 - flyer.from.left - flyer.from.width / 2, y: spot.top + rect.height / 2 - flyer.from.top - flyer.from.height / 2 };
}

/** The translation that brings a flyer to a spot of its layer. */
export const offsetTo = (flyer: Flyer, spot: Spot) => ({ x: spot.left - flyer.from.left, y: spot.top - flyer.from.top });
