import type { CategoryId } from "./data";

/** A category drawn in the existing tag tones (page-tags.css): the prototype needs no colour tokens of its own (plan § 2.2). */
const TONES: Record<CategoryId, string> = { tech: "blue", domain: "teal", process: "amber", product: "violet", comm: "rose" };
export const toneOf = (category: CategoryId) => TONES[category];
