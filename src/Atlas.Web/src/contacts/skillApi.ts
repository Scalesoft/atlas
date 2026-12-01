import { api, post, put } from "../api";
import type { ContactData } from "./contactData";

/**
 * Znalosti (docs/skills-design.md, docs/atlas-5.3-plan.md): what a person worked on and knows, people by knowledge, the topic catalog (page
 * tags with aliases) and its categories. The server never sends anonymous ratings one by one: `score` is the shared self-assessment with the
 * colleagues' average from three on. A level is optional (5.3): a record without one is a topic of the person all the same.
 */
export type SkillVisibility = "private" | "shared" | "signed";
/** `level` null: recorded without a level. */
export interface SkillRater { name: string; level: number | null; visibility: SkillVisibility; note?: string | null }
/** One topic of a person (in general or, `contextId`, in a product); `score` null when the reader may see no number (`fewPeers`: colleagues
 *  rated it, too few for an average that keeps the anonymous ones anonymous). `level` the level the reader sees (null: none given),
 *  `rank` the knowledge score (level × recency), `updatedAt` the newest date the reader may see. */
export interface ContactSkill {
  tagId: string; name: string; score: number | null; self?: number | null; selfNote?: string | null; peers: number; fewPeers: boolean;
  mine?: number | null; myVisibility?: SkillVisibility | null; myNote?: string | null; raters: SkillRater[]; evidence: number;
  /** The broader topic (part of). */
  group?: string | null;
  /** `peers` counts the anonymous ratings by band (3, 5, 10, 20, 50): at least this many colleagues. */
  peersAtLeast?: boolean;
  contextId?: string | null; contextName?: string | null; categoryId?: string | null; updatedAt?: string | null;
  selfRecorded?: boolean; mineRecorded?: boolean; rank?: number; level?: number | null;
}
export interface TopicRef { id: string; name: string; people: number; matched?: string | null; categoryId?: string | null }
/** A topic near another by meaning: from 0.80 its people are found too, from 0.70 a suggestion only. */
export interface NearTopic { id: string; name: string; people: number; similarity: number; categoryId?: string | null }
/** `moderate`: the reader may remove a topic from the person for everyone (the person or a wiki admin); `related`: topics near one's own. */
export interface ContactSkills { contactId: string; name: string; self: boolean; skills: ContactSkill[]; suggested: TopicRef[]; moderate?: boolean; related?: TopicRef[] | null }
export interface TopicView {
  id: string; name: string; aliases: string[]; parents: TopicRef[]; children: TopicRef[]; related?: TopicRef[] | null;
  categoryId?: string | null; categoryInherited?: boolean; near?: NearTopic[] | null;
}
export type TopicLinkKind = "part_of" | "related";
export type CategoryTone = "blue" | "violet" | "teal" | "amber" | "rose";
export interface TopicCategory { id: string; name: string; tone: CategoryTone; icon?: string | null; order: number }
export interface TaggedPage { id: string; title: string; spaceName: string }
export interface EvidencePage { pageId: string; title: string; spaceName: string }
/** A person found by knowledge: `relation` exact | narrower | broader | related | name, `similarity` of a related topic, `contextSimilarity`
 *  how close the skill's product is to the asked one (1 the same). */
export interface PersonMatch {
  contactId: string; contact: ContactData; account: boolean; skill?: ContactSkill | null; relation: "exact" | "narrower" | "broader" | "related" | "name";
  similarity?: number | null; contextSimilarity?: number | null; score: number; inContext: boolean; pages: EvidencePage[];
}
export interface Facet { value: string; count: number }
/** People by knowledge: what the query names and the people, exact ones before related ones; without a topic the people by name. */
export interface PeopleResult {
  topic?: TopicView | null; context?: TopicRef | null; organization?: string | null; minLevel: number; meaning?: number | null;
  exact: PersonMatch[]; related: PersonMatch[]; near: NearTopic[]; byName: PersonMatch[]; total: number; organizations: Facet[];
}
export interface SkillCluster { categoryId?: string | null; people: number; topics: TopicRef[] }
export interface SkillMap { categories: TopicCategory[]; clusters: SkillCluster[] }
/** One row of the knowledge editor: a topic by text, optionally in a product, the level or none, a note and the visibility, or `remove`. */
export interface SkillItem { topic: string; level?: number | null; note?: string | null; visibility?: SkillVisibility; context?: string | null; remove?: boolean }
/** `everyone` with level null: the topic goes from the person for everyone (`moderate` only). */
export interface RateSkillRequest { topic: string; level: number | null; visibility?: SkillVisibility; note?: string | null; everyone?: boolean }
export interface PeopleQuery { q?: string; topicId?: string; minLevel?: number; organization?: string; limit?: number }

const id = (value: string) => encodeURIComponent(value);
const query = (values: Record<string, string | number | undefined>) =>
  Object.entries(values).filter(([, value]) => value !== undefined && value !== "" && value !== 0).map(([key, value]) => `${key}=${id(String(value))}`).join("&");

export const skillApi = {
  contact: (contactId: string, signal?: AbortSignal) => api<ContactSkills>(`/contacts/${id(contactId)}/skills`, { signal }),
  rate: (contactId: string, request: RateSkillRequest) => put<ContactSkills>(`/contacts/${id(contactId)}/skills`, request),
  /** The editor's changed rows at once (one transaction). */
  save: (contactId: string, items: SkillItem[]) => put<ContactSkills>(`/contacts/${id(contactId)}/skills/batch`, { items }),
  people: (request: PeopleQuery, signal?: AbortSignal) => api<PeopleResult>(`/skills/people?${query({ ...request })}`, { signal }),
  map: (organization?: string, signal?: AbortSignal) => api<SkillMap>(`/skills/map?${query({ organization })}`, { signal }),
  topic: (tagId: string, signal?: AbortSignal) => api<TopicView>(`/skills/topics/${id(tagId)}`, { signal }),
  topics: (q: string, signal?: AbortSignal) => api<{ items: TopicRef[] }>(`/skills/topics?q=${id(q)}`, { signal }),
  merge: (tagId: string, intoId: string) => post<TopicView>(`/skills/topics/${id(tagId)}/merge`, { intoId }),
  link: (tagId: string, otherId: string, kind: TopicLinkKind, remove = false) => put<TopicView>(`/skills/topics/${id(tagId)}/parents`, { parentId: otherId, kind, remove }),
  categories: (signal?: AbortSignal) => api<TopicCategory[]>("/skills/categories", { signal }),
  categorize: (tagId: string, categoryId: string | null) => put<TopicView>(`/skills/topics/${id(tagId)}/category`, { categoryId }),
  addCategory: (category: Pick<TopicCategory, "name" | "tone">) => post<TopicCategory[]>("/skills/categories", category),
  changeCategory: (categoryId: string, category: Pick<TopicCategory, "name" | "tone"> & { order?: number }) => put<TopicCategory[]>(`/skills/categories/${id(categoryId)}`, category),
  removeCategory: (categoryId: string) => api<TopicCategory[]>(`/skills/categories/${id(categoryId)}`, { method: "DELETE" }),
  /** The readable pages carrying the topic's tag (the page tags' own listing). */
  pages: async (tagId: string, signal?: AbortSignal) => (await api<{ items: TaggedPage[] }>(`/tags/${id(tagId)}/pages?limit=5`, { signal })).items,
};
export type SkillApi = typeof skillApi;

/** The level a reader sees for a topic: the server's (the summary, the person's own, the signed ones, the reader's own), null for none. */
export const shownLevel = (skill: ContactSkill) => skill.level ?? skill.score ?? skill.mine ?? null;
