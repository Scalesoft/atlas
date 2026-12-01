import t from "../i18n/knowledge";
import { useWorkspacePanel } from "../composables/useWorkspacePanel";
import { lazyComponent } from "../lazyComponent";
import LoadingSkeleton from "../components/LoadingSkeleton.vue";

/** The topic dock (TopicDock) loads with its first opening; one wrapper keeps the identity the panel compares. */
const TopicDock = lazyComponent(() => import("../components/contacts/TopicDock.vue"), { loading: LoadingSkeleton });

/** Opens a topic's dock (plan §4.2 „Správa tématu“): its category, spellings, links, related topics and people. */
export function showTopicDock(tagId: string) {
  useWorkspacePanel().show({ label: t.topic, content: TopicDock, props: { tagId } });
}
