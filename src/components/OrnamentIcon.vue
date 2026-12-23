<script setup>
/** 'polaroid' = a little polaroid · 'fu' = the 福 diamond used as wax seal and stamp */
defineProps({ type: { type: String, required: true }, size: { type: Number, default: 40 } });
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 64 64" class="orn-icon" aria-hidden="true">
    <g v-if="type === 'polaroid'">
      <g transform="rotate(-6 32 32)">
        <rect x="13" y="8" width="38" height="47" rx="2" fill="#e2bf6e" />
        <rect x="17" y="12" width="30" height="28" fill="#8c1d18" />
        <path d="M17 40l9-10 6 6 5-4 10 8z" fill="#eac982" opacity=".85" />
        <circle cx="40" cy="19" r="3" fill="#f3eee1" opacity=".9" />
        <path d="M19 47h18" stroke="#25190e" stroke-width="2" stroke-linecap="round" opacity=".55" />
      </g>
    </g>
    <g v-else>
      <rect x="13" y="13" width="38" height="38" rx="2" transform="rotate(45 32 32)" fill="#c9352a" />
      <rect x="16" y="16" width="32" height="32" rx="1" transform="rotate(45 32 32)" fill="none" stroke="#f6cf7c" stroke-width="1.4" />
      <text x="32" y="33" text-anchor="middle" dominant-baseline="central" class="fu">福</text>
    </g>
  </svg>
</template>

<style scoped>
.orn-icon { display: block; filter: drop-shadow(0 2px 5px rgba(90, 20, 10, .3)); }
.fu { font: 28px 'CNY Brush', 'Ma Shan Zheng', 'Kaiti SC', KaiTi, serif; fill: #f6cf7c; }
</style>
