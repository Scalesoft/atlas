<script setup lang="ts">
import type { TooltipProviderProps } from "reka-ui"
import { TooltipProvider } from "reka-ui"

// 400 ms everywhere: the application's provider passes the same, so the gallery and a component mounted on its own
// open a tip after the same delay (a keyboard focus opens it at once). Only a keyboard focus (:focus-visible) does: a focus a script
// moved after a mouse click (the sidebar's collapse hands it to the button that shows it) left its tip over the page.
const props = withDefaults(defineProps<TooltipProviderProps>(), {
  delayDuration: 400,
  ignoreNonKeyboardFocus: true,
})
</script>

<template>
  <TooltipProvider v-bind="props">
    <slot />
  </TooltipProvider>
</template>
