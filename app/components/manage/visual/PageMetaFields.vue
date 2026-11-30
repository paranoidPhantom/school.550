<script setup lang="ts">
import { pageMetadata, writePageMetadata, type PageMetaKey } from "./source";

const props = defineProps<{ raw: string }>();
const emit = defineEmits<{ edit: [PageMetaKey, string]; markdown: [] }>();
const meta = computed(() => pageMetadata(props.raw));
const canEdit = (key: PageMetaKey) =>
	writePageMetadata(props.raw || "---\n---", key, "") != null;
</script>

<template>
	<details
		class="mb-4 rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-800"
	>
		<summary class="cursor-pointer text-sm font-medium">
			Настройки страницы
		</summary>
		<div class="mt-3 grid gap-3">
			<UFormGroup label="Название страницы">
				<UInput
					:model-value="meta.title ?? ''"
					:disabled="!canEdit('title')"
					@update:model-value="emit('edit', 'title', $event)"
				/>
			</UFormGroup>
			<UFormGroup label="Описание страницы">
				<UTextarea
					:model-value="meta.description ?? ''"
					:disabled="!canEdit('description')"
					autoresize
					@update:model-value="emit('edit', 'description', $event)"
				/>
			</UFormGroup>
			<UButton
				variant="ghost"
				size="xs"
				class="justify-self-start"
				@click="emit('markdown')"
				>Другие параметры в Markdown</UButton
			>
		</div>
	</details>
</template>
