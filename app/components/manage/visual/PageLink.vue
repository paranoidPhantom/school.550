<script setup lang="ts">
import type { PageOption } from "./types";

const props = defineProps<{ pages: PageOption[] }>();
const model = defineModel<string>({ required: true });
const emit = defineEmits<{ page: [PageOption] }>();
const listId = useId();
const query = ref("");
const open = ref(false);
const dirty = ref(false);
const active = ref(-1);
const normalize = (value: string) =>
	value.toLocaleLowerCase("ru").replaceAll("ё", "е");
const options = computed(() => {
	const words = normalize(query.value.trim()).split(/\s+/).filter(Boolean);
	if (/^(?:https?:\/\/|mailto:|tel:|#)/i.test(query.value.trim())) return [];
	return props.pages
		.filter((page) =>
			words.every((word) => normalize(page.label).includes(word)),
		)
		.slice(0, 12);
});
const address = computed(() => {
	const value = query.value.trim();
	return /^(?:https?:\/\/\S+|mailto:\S+|tel:\S+|(?:\/(?!\/)|\.\.?\/|#)\S*)$/i.test(
		value,
	)
		? value
		: undefined;
});
const showResults = computed(
	() =>
		open.value &&
		(options.value.length > 0 ||
			(dirty.value &&
				query.value.trim() !== "" &&
				address.value == null)),
);

function reset() {
	open.value = false;
	dirty.value = false;
	active.value = -1;
	query.value = "";
}

function select(page: PageOption) {
	reset();
	emit("page", page);
}

function finish() {
	if (dirty.value && (address.value != null || !query.value.trim()))
		model.value = address.value ?? "";
	reset();
}

function change(value: string) {
	query.value = value;
	dirty.value = true;
	open.value = true;
	active.value = -1;
}

function onKeydown(event: KeyboardEvent) {
	if (event.isComposing) return;
	if (
		(event.key === "ArrowDown" || event.key === "ArrowUp") &&
		options.value.length
	) {
		event.preventDefault();
		open.value = true;
		const count = options.value.length;
		active.value =
			event.key === "ArrowDown"
				? (active.value + 1) % count
				: active.value <= 0
					? count - 1
					: active.value - 1;
		nextTick(() =>
			document
				.getElementById(`${listId}-${active.value}`)
				?.scrollIntoView({ block: "nearest" }),
		);
	} else if (event.key === "Enter" && open.value) {
		event.preventDefault();
		const page =
			options.value[active.value] ??
			(dirty.value
				? (options.value.find(
						(page) => page.slug === query.value.trim(),
					) ?? (address.value == null ? options.value[0] : undefined))
				: undefined);
		if (page) select(page);
		else finish();
	} else if (event.key === "Escape" && open.value) {
		event.preventDefault();
		event.stopPropagation();
		reset();
	}
}
</script>

<template>
	<div class="relative">
		<UInput
			:model-value="dirty ? query : model"
			aria-label="Адрес ссылки или название страницы"
			placeholder="Название страницы, /адрес или https://…"
			autocomplete="off"
			role="combobox"
			aria-autocomplete="list"
			:aria-expanded="showResults"
			:aria-controls="showResults ? listId : undefined"
			:aria-activedescendant="
				showResults && active >= 0 ? `${listId}-${active}` : undefined
			"
			@focus="
				query = '';
				open = true;
			"
			@blur="finish"
			@update:model-value="change"
			@keydown="onKeydown"
		/>
		<ul
			v-if="showResults"
			:id="listId"
			role="listbox"
			aria-label="Страницы сайта"
			class="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-md border bg-white p-1 text-sm shadow-lg dark:border-gray-700 dark:bg-gray-900"
			@mousedown.prevent
		>
			<li
				v-for="(page, index) in options"
				:id="`${listId}-${index}`"
				:key="page.slug"
				role="option"
				:aria-selected="index === active"
				class="cursor-pointer break-words rounded px-2 py-1.5 hover:bg-gray-100 aria-selected:bg-gray-100 dark:hover:bg-gray-800 dark:aria-selected:bg-gray-800"
				@click="select(page)"
			>
				<span v-if="page.title" class="block font-medium">{{
					page.title
				}}</span>
				<span :class="page.title && 'text-xs text-gray-500'">{{
					page.slug
				}}</span>
			</li>
			<li
				v-if="!options.length"
				role="presentation"
				class="px-2 py-1.5 text-gray-500"
			>
				Страницы не найдены
			</li>
		</ul>
	</div>
</template>
