<script setup lang="ts">
import { EditorContent, useEditor } from "@tiptap/vue-3";
import { BubbleMenu } from "@tiptap/vue-3/menus";
import { CellSelection, isInTable, selectionCell } from "@tiptap/pm/tables";
import PageLink from "./PageLink.vue";
import type { PageOption } from "./types";
import {
	parseRichMarkdown,
	preserveRichSource,
	richExtensions,
} from "./richMarkdown";
import { slashSuggestion } from "./slashSuggestion";
import { orderedListEnter } from "./orderedListEnter";
import type { BlockCommand } from "./commands";

const props = defineProps<{ pages: PageOption[] }>();
const model = defineModel<string>({ required: true });
const emit = defineEmits<{ insert: [BlockCommand, string] }>();
const linking = ref(false);
const url = ref("");
let lastOutput = model.value;
const editor = useEditor({
	extensions: [
		...richExtensions,
		orderedListEnter,
		slashSuggestion(
			(item, right) => emit("insert", item, right),
			(content) => preserveRichSource(lastOutput, content),
		),
	],
	content: parseRichMarkdown(model.value),
	editorProps: {
		attributes: {
			"aria-label": "Текст блока",
			class: "min-h-8 outline-none",
		},
	},
	onUpdate({ editor }) {
		lastOutput = preserveRichSource(lastOutput, editor.getJSON());
		if (lastOutput !== model.value) model.value = lastOutput;
	},
});

function activeCell() {
	const instance = editor.value;
	if (!instance || !isInTable(instance.state)) return null;
	const cell = instance.view.nodeDOM(selectionCell(instance.state).pos);
	return cell instanceof HTMLElement ? cell : null;
}

watch(model, (value) => {
	const instance = editor.value;
	if (!instance || value === lastOutput) return;
	lastOutput = value;
	instance.commands.setContent(parseRichMarkdown(value), {
		emitUpdate: false,
	});
});

function editLink() {
	url.value = editor.value?.getAttributes("link").href ?? "";
	linking.value = true;
}
const validLink = computed(
	() =>
		!url.value.trim() ||
		/^(https?:\/\/|mailto:|tel:|\/(?!\/)|\.\.?\/|#)/i.test(url.value.trim()),
);
function applyLink() {
	const instance = editor.value;
	if (!instance || !validLink.value) return;
	const href = url.value.trim();
	const chain = instance.chain().focus().extendMarkRange("link");
	if (href) chain.setLink({ href }).run();
	else chain.unsetLink().run();
	linking.value = false;
}
</script>

<template>
	<div>
		<BubbleMenu
			v-if="editor"
			:editor="editor"
			plugin-key="visualTableMenu"
			:update-delay="0"
			:options="{ placement: 'top-start', strategy: 'fixed', offset: 6 }"
			:get-referenced-virtual-element="activeCell"
			:should-show="
				({ view, state }) =>
					view.hasFocus() &&
					!linking &&
					isInTable(state) &&
					(state.selection.empty ||
						state.selection instanceof CellSelection)
			"
		>
			<div
				class="flex flex-wrap items-center gap-1 rounded-lg border bg-white p-1 shadow dark:border-gray-700 dark:bg-gray-900"
				role="group"
				aria-label="Редактирование таблицы"
				@mousedown.prevent
			>
				<UButton
					size="xs"
					variant="ghost"
					icon="i-heroicons-plus-20-solid"
					aria-label="Добавить строку ниже"
					title="Добавить строку ниже"
					@click="editor.chain().focus().addRowAfter().run()"
					>Строка</UButton
				>
				<UButton
					size="xs"
					variant="ghost"
					icon="i-heroicons-plus-20-solid"
					aria-label="Добавить столбец справа"
					title="Добавить столбец справа"
					@click="editor.chain().focus().addColumnAfter().run()"
					>Столбец</UButton
				>
				<UButton
					size="xs"
					variant="ghost"
					:disabled="!editor.can().deleteRow()"
					@click="editor.chain().focus().deleteRow().run()"
					>Удалить строку</UButton
				>
				<UButton
					size="xs"
					variant="ghost"
					:disabled="!editor.can().deleteColumn()"
					@click="editor.chain().focus().deleteColumn().run()"
					>Удалить столбец</UButton
				>
				<UButton
					size="xs"
					variant="ghost"
					color="red"
					@click="editor.chain().focus().deleteTable().run()"
					>Удалить таблицу</UButton
				>
			</div>
		</BubbleMenu>
		<BubbleMenu
			v-if="editor"
			:editor="editor"
			:should-show="
				({ state }) =>
					!state.selection.empty &&
					!(state.selection instanceof CellSelection) &&
					!linking
			"
		>
			<div
				class="flex gap-1 rounded-lg border bg-white p-1 shadow dark:border-gray-700 dark:bg-gray-900"
				@mousedown.prevent
			>
				<UButton
					size="xs"
					variant="ghost"
					aria-label="Полужирный"
					@click="editor.chain().focus().toggleBold().run()"
					><strong>Ж</strong></UButton
				>
				<UButton
					size="xs"
					variant="ghost"
					aria-label="Курсив"
					@click="editor.chain().focus().toggleItalic().run()"
					><em>К</em></UButton
				>
				<UButton
					size="xs"
					variant="ghost"
					aria-label="Зачёркнутый"
					@click="editor.chain().focus().toggleStrike().run()"
					><s>З</s></UButton
				>
				<UButton
					size="xs"
					variant="ghost"
					aria-label="Заголовок"
					@click="
						editor.chain().focus().toggleHeading({ level: 2 }).run()
					"
					>H2</UButton
				>
				<UButton size="xs" variant="ghost" @click="editLink"
					>Ссылка</UButton
				>
			</div>
		</BubbleMenu>
		<MarkdownFormatter
			><EditorContent :editor="editor" class="__rich-markdown"
		/></MarkdownFormatter>
		<UModal v-model="linking">
			<UCard>
				<template #header>Ссылка</template>
				<PageLink
					v-model="url"
					:pages="props.pages"
					@page="url = $event.slug"
				/>
				<template #footer
					><UButton :disabled="!validLink" @click="applyLink"
						>Применить</UButton
					></template
				>
			</UCard>
		</UModal>
	</div>
</template>

<style scoped>
.__rich-markdown :deep(.tiptap > * + *) {
	margin-top: 1rem;
}
.__rich-markdown :deep(.tableWrapper) {
	overflow-x: auto;
	padding: 1px;
}
.__rich-markdown :deep(td),
.__rich-markdown :deep(th) {
	min-width: 6rem;
	vertical-align: top;
}
.__rich-markdown :deep(.tiptap > hr) {
	@apply flex items-center gap-3 rounded border-0 bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-600 opacity-100 dark:bg-gray-800 dark:text-gray-300;
}
.__rich-markdown :deep(.tiptap > hr::before) {
	content: "Разделитель";
	@apply flex-1 text-center;
}
.__rich-markdown :deep(img) {
	max-height: 16rem;
	object-fit: contain;
}
.__rich-markdown :deep(pre) {
	white-space: pre-wrap;
}
.__rich-markdown
	:deep(
		.tiptap
			> p:first-child:only-child:has(
				> br.ProseMirror-trailingBreak
			):before
	) {
	content: "Введите текст или нажмите /";
	opacity: 0.5;
	pointer-events: none;
	height: 0;
	float: left;
}
</style>
