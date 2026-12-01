import { ref } from "vue";
import { locale } from "../i18n";
import t from "../i18n/knowledge";
import { skillApi, type CategoryTone, type ContactSkill, type PersonMatch, type SkillApi, type TopicCategory } from "./skillApi";

/** Znalosti 5.3: the texts and tones every view of knowledge shares (the person row, the dock, the editor, the clusters). */

/** The one label of the level dots (`title` and `aria-label` alike): „Úroveň 4 z 5: Pokročile (řeší i složité případy)“. */
export const levelLabel = (level: number) => {
  const index = Math.min(5, Math.max(1, Math.round(level))) - 1;
  return t.levelLabel(index + 1, t.levels[index]!, t.levelHints[index]!);
};

/** A similarity as the plan writes it, two decimals in the reader's locale („0,90“); formatNumber would drop the trailing zero. */
const similarities = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const similarityText = (value: number) => similarities.format(value);

/** „před 3 měsíci“ from a date, „tento měsíc“ within one. */
export function ago(date: string | null | undefined, now = Date.now()) {
  if (!date) return "";
  const months = Math.floor((now - Date.parse(date)) / (30.44 * 24 * 3600 * 1000));
  return months < 1 ? t.thisMonth : months < 12 ? t.monthsAgo(months) : t.yearsAgo(Math.floor(months / 12));
}

/** One sober line of facts: no first or second person, no judgement, no confirmations (plan §4.5). */
export function metaLine(skill: ContactSkill | null | undefined, now = Date.now()) {
  if (!skill) return "";
  return [skill.level == null ? t.levelNone : "", skill.updatedAt ? t.updated(ago(skill.updatedAt, now)) : ""].filter(Boolean).join(" · ");
}

/** The product of a match and how close it is to the asked one (overlapping products, plan §2.4); empty for the same or none asked. */
export function contextNote(match: PersonMatch) {
  const similarity = match.contextSimilarity;
  return similarity == null || similarity >= 1 ? "" : similarity >= 0.8 ? t.relatedProduct(similarityText(similarity)) : t.otherProduct;
}

/** The topic a match is shown with: the person's own (a related or broader one), never the asked one renamed. */
export const matchTopic = (match: PersonMatch) => match.skill?.name ?? "";

/** The topic's name with the product it is in: „Informované souhlasy · Portál pacienta“. */
export const skillName = (skill: Pick<ContactSkill, "name" | "contextName">) => (skill.contextName ? t.inTopic(skill.name, skill.contextName) : skill.name);

/** The installation's categories, loaded once per page load (the list is short and changes rarely); the tone of a topic by its category. */
const categories = ref<TopicCategory[]>([]);
let loading: Promise<void> | null = null;
export function useTopicCategories(api: Pick<SkillApi, "categories"> = skillApi) {
  loading ??= api.categories().then(list => { categories.value = list; }).catch(() => { loading = null; });
  return { categories, reload: async () => { categories.value = await api.categories(); } };
}
export const categoryOf = (id: string | null | undefined) => categories.value.find(category => category.id === id);
/** A topic without a category is drawn in the accent (`undefined` tone). */
export const toneOf = (id: string | null | undefined): CategoryTone | undefined => categoryOf(id)?.tone;
/** For the gallery: categories set without a request. */
export function setTopicCategories(list: TopicCategory[]) { categories.value = list; loading = Promise.resolve(); }
