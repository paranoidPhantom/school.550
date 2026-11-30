<script setup lang="ts">
import { readHtmlBlock } from "./htmlSource";

const model = defineModel<string>({ required: true });
const emit = defineEmits<{ markdown: [] }>();
const html = computed(() => readHtmlBlock(model.value));
const legacy = computed(
	() => html.value?.tag === "a" && html.value.get("href") == null,
);
const address = computed(
	() =>
		html.value?.get(
			html.value.tag === "img" ? "src" : legacy.value ? "ahref" : "href",
		) ?? "",
);
const safeImage = computed(() =>
	/^(?:https?:\/\/|\/(?![/\\])|\.\.?\/)/i.test(address.value)
		? address.value
		: undefined,
);
const width = computed(() => html.value?.get("width") ?? "");
const imageWidth = computed(() =>
	/^\d+(?:\.\d+)?%?$/.test(width.value)
		? width.value + (width.value.endsWith("%") ? "" : "px")
		: undefined,
);
const imageFailed = ref(false);
watch(address, () => {
	imageFailed.value = false;
});

function write(name: string, value: string, replace = name) {
	const block = html.value;
	if (block && (replace !== name || block.get(name) !== value))
		model.value = block.write(name, value, replace);
}
</script>

<template>
	<div class="space-y-2">
		<template v-if="html?.tag === 'img'">
			<img
				v-if="safeImage && !imageFailed"
				:src="safeImage"
				:alt="html.get('alt') ?? ''"
				:style="{ width: imageWidth }"
				class="h-auto max-w-full"
				loading="lazy"
				@error="imageFailed = true"
			>
			<p v-else class="text-sm text-gray-500">
				Предпросмотр изображения недоступен
			</p>
			<details class="text-sm">
				<summary
					class="cursor-pointer text-gray-500 dark:text-gray-400"
				>
					Настройки изображения
				</summary>
				<div
					class="mt-2 space-y-2 rounded bg-gray-50 p-2 dark:bg-gray-900"
				>
					<UFormGroup label="Адрес изображения">
						<UInput
							:model-value="address"
							@update:model-value="write('src', $event)"
						/>
					</UFormGroup>
					<UFormGroup
						label="Ширина"
						help="В пикселях или процентах, например 80%"
					>
						<UInput
							:model-value="width"
							@update:model-value="write('width', $event)"
						/>
					</UFormGroup>
					<UFormGroup label="Описание изображения">
						<UInput
							:model-value="html.get('alt') ?? ''"
							@update:model-value="write('alt', $event)"
						/>
					</UFormGroup>
					<UButton size="xs" variant="ghost" @click="emit('markdown')"
						>Редактировать HTML в Markdown</UButton
					>
				</div>
			</details>
		</template>
		<template v-else-if="html?.tag === 'a'">
			<p v-if="html.label" class="break-words text-sm">
				{{ html.label }}
			</p>
			<UFormGroup label="Адрес ссылки">
				<UInput
					:model-value="address"
					@update:model-value="
						write(legacy ? 'ahref' : 'href', $event)
					"
				/>
			</UFormGroup>
			<UAlert
				v-if="legacy"
				color="amber"
				title="В HTML указано ahref вместо href. Ссылка не работает."
			/>
			<UButton
				v-if="legacy"
				size="xs"
				variant="soft"
				@click="write('href', address, 'ahref')"
				>Исправить на href</UButton
			>
		</template>
		<UButton
			v-if="html?.tag !== 'img'"
			size="xs"
			variant="ghost"
			@click="emit('markdown')"
			>Редактировать HTML в Markdown</UButton
		>
	</div>
</template>
