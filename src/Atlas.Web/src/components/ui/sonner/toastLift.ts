import { onBeforeUnmount, onMounted } from "vue";

const mounted = new Map<string, number>();

/**
 * While the calling component is mounted, the toasts sit above what it keeps at the page's bottom edge (Sonner.vue): an attribute on
 * the root, not `:root:has(…)`, which made every DOM change of the application restyle the page.
 */
export function useToastLift(name: "mobile-bar" | "board") {
  const attribute = `data-toast-lift-${name}`;
  onMounted(() => {
    mounted.set(name, (mounted.get(name) ?? 0) + 1);
    document.documentElement.setAttribute(attribute, "");
  });
  onBeforeUnmount(() => {
    const left = (mounted.get(name) ?? 1) - 1;
    mounted.set(name, left);
    if (!left) document.documentElement.removeAttribute(attribute);
  });
}
