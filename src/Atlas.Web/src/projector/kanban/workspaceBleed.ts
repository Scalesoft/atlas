import { onBeforeUnmount, shallowRef, watch, type Ref } from "vue";

/**
 * The Kanban takes the workspace's whole width (owner's decision 7), not the reading measure of the page it stands in: while `active`,
 * the element reaches from the workspace's left to its right edge, inside the page gutter (--atlas-page-gutter: 3 % of the workspace,
 * 16–48 px). Measured, because the measure is the page's and the room is the workspace's (`.workspace-content`, with the sidebar and the
 * dock open or closed); none outside a workspace (the gallery), where the element keeps its place.
 */
export function useWorkspaceBleed(element: Ref<HTMLElement | undefined>, active: Ref<boolean>) {
  const style = shallowRef<Record<string, string>>({});
  let observer: ResizeObserver | undefined;
  let marked: Element | null | undefined;
  // Its overview lets it reach out (requirements.css, OverviewView.vue): an attribute on the overview's node view, which ProseMirror
  // ignores (a top-level block it does not: overviewNode.ts marks one that holds the overview), not a :has() over the editor's blocks.
  const mark = (block: Element | null | undefined) => { if (block === marked) return; marked?.removeAttribute("data-workspace-bleed"); block?.setAttribute("data-workspace-bleed", ""); marked = block; };
  const measure = () => {
    const self = element.value, parent = self?.parentElement, room = self?.closest<HTMLElement>(".workspace-content");
    mark(active.value ? self?.closest(".atlas-overview-node") : null);
    if (!active.value || !self || !parent || !room) { style.value = {}; return; }
    const box = room.getBoundingClientRect(), from = parent.getBoundingClientRect(), gutter = Math.min(48, Math.max(16, box.width * 0.03));
    const width = Math.max(from.width, box.width - 2 * gutter), left = box.left + gutter - from.left;
    const next = { boxSizing: "border-box", width: `${Math.round(width)}px`, maxWidth: "none", marginLeft: `${Math.round(Math.min(0, left))}px`, marginRight: "0" };
    if (next.width !== style.value.width || next.marginLeft !== style.value.marginLeft) style.value = next;
  };
  watch([element, active], ([self, on]) => {
    observer?.disconnect();
    const room = self?.closest<HTMLElement>(".workspace-content");
    if (self && on && room) {
      observer = new ResizeObserver(measure);
      observer.observe(room);
      if (self.parentElement) observer.observe(self.parentElement);
    }
    measure();
  }, { flush: "post", immediate: true });
  onBeforeUnmount(() => { observer?.disconnect(); mark(null); });
  return style;
}
