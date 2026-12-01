<script setup lang="ts">
import { computed } from "vue";
import t from "../../i18n/knowledge";
import { categoryOf } from "../../contacts/knowledge";
import type { SkillCluster, TopicRef } from "../../contacts/skillApi";

/**
 * Knowledge clusters (plan §4.2, Knihovna → Lidé with an empty search): one card per category in its colour (top stripe, dot, name, number of
 * people), its topics as chips with the number of people, deeper tint for more people, most first. Cards fill the room (`auto-fill`), one
 * under another on a phone. A topic emits `pick` (the screen searches it). Lists of buttons, so the whole map works from the keyboard and a
 * screen reader; no SVG, no graph library. Why not SkillBars: those are one person's topics by level; this is everybody's topics by category.
 * Why not the 5.1 SkillGraph: a force graph tangles from sixty topics on and reads with neither keyboard nor reader.
 */
const props = defineProps<{ clusters: readonly SkillCluster[] }>();
const emit = defineEmits<{ pick: [topic: TopicRef] }>();
const most = computed(() => Math.max(1, ...props.clusters.flatMap(cluster => cluster.topics.map(topic => topic.people))));
const named = (cluster: SkillCluster) => categoryOf(cluster.categoryId)?.name ?? t.uncategorized;
</script>

<template>
  <div class="skill-clusters tags-ui atlas-stagger" role="group" :aria-label="t.clustersLabel" data-skill-clusters>
    <section v-for="cluster in clusters" :key="cluster.categoryId ?? 'none'" class="skill-cluster" :data-tone="categoryOf(cluster.categoryId)?.tone"
      :aria-labelledby="`skill-cluster-${cluster.categoryId ?? 'none'}`">
      <h2 :id="`skill-cluster-${cluster.categoryId ?? 'none'}`" class="skill-cluster-title">
        <span class="skill-cluster-dot" aria-hidden="true" /><span class="skill-cluster-name" :title="named(cluster)">{{ named(cluster) }}</span>
        <span class="skill-cluster-count">{{ t.people(cluster.people) }}</span>
      </h2>
      <ul class="skill-cluster-topics">
        <li v-for="topic in cluster.topics" :key="topic.id">
          <button type="button" class="skill-cluster-topic" :style="{ '--share': topic.people / most }" :title="t.clusterTopic(topic.name, t.people(topic.people))"
            :aria-label="t.clusterTopic(topic.name, t.people(topic.people))" @click="emit('pick', topic)">
            <span class="skill-cluster-topic-name">{{ topic.name }}</span><span class="skill-cluster-topic-count" aria-hidden="true">{{ topic.people }}</span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.skill-clusters { container-type: inline-size; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 12px; align-items: start; }
.skill-cluster { --tag-ink: var(--accent); display: grid; gap: 10px; min-width: 0; padding: 14px 16px 16px; border: 1px solid color-mix(in srgb, var(--tag-ink) 28%, var(--line));
  border-top: 3px solid var(--tag-ink); border-radius: var(--atlas-radius-lg, 14px); background: color-mix(in srgb, var(--tag-ink) 5%, var(--surface));
  content-visibility: auto; contain-intrinsic-size: auto 180px; }
.skill-cluster-title { display: flex; align-items: center; gap: 8px; min-width: 0; margin: 0; color: var(--tag-ink); font-size: 15px; }
.skill-cluster-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skill-cluster-dot { flex: none; width: 10px; height: 10px; border-radius: 50%; background: var(--tag-ink); }
.skill-cluster-count { flex: none; margin-left: auto; color: var(--muted); font-size: 12.5px; font-weight: 500; }
.skill-cluster-topics { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.skill-cluster-topics > li { min-width: 0; max-width: 100%; }
.skill-cluster-topic { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 3px 4px 3px 10px; border: 1px solid color-mix(in srgb, var(--tag-ink) 30%, transparent);
  border-radius: 999px; background: color-mix(in srgb, var(--tag-ink) calc(6% + var(--share) * 22%), var(--surface)); color: var(--text); font: inherit; font-size: 13px;
  font-weight: 550; cursor: pointer; transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out),
  scale var(--atlas-motion-fast) var(--atlas-ease-out); }
.skill-cluster-topic-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skill-cluster-topic:active { scale: var(--atlas-press); }
@media (hover: hover) and (pointer: fine) { .skill-cluster-topic:hover { border-color: var(--tag-ink); box-shadow: var(--st-hover-shadow, var(--refresh-card-shadow-hover)); } }
.skill-cluster-topic:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.skill-cluster-topic-count { flex: none; min-width: 20px; padding: 0 6px; border-radius: 999px; background: var(--tag-ink); color: var(--surface); font-size: 11.5px; font-weight: 700;
  text-align: center; font-variant-numeric: tabular-nums; }
</style>
