<script setup lang="ts">
import { isImage, isPdf } from "./assets";
import type { Asset } from "./assets";

const props = defineProps<{ item: Asset }>();
const failed = ref(false);
watch(
	() => props.item.url,
	() => {
		failed.value = false;
	},
);
</script>

<template>
	<span
		class="grid aspect-[4/3] w-full place-items-center overflow-hidden rounded bg-gray-100 text-gray-500 dark:bg-gray-800"
	>
		<img
			v-if="isImage(item.name) && !failed"
			:src="item.url"
			alt=""
			loading="lazy"
			decoding="async"
			class="h-full w-full object-contain"
			@error="failed = true"
		>
		<UIcon
			v-else
			:name="failed ? 'i-heroicons-photo' : 'i-heroicons-document'"
			class="h-7 w-7"
			aria-hidden="true"
		/>
		<span v-if="failed" class="sr-only">Предпросмотр недоступен</span>
		<span v-else-if="isPdf(item.name)" class="text-xs font-medium"
			>PDF</span
		>
	</span>
</template>
