<script setup lang="ts">
import RichBlock from "./RichBlock.vue";
import MdcFields from "./MdcFields.vue";
import AssetPicker from "./AssetPicker.vue";
import PageMetaFields from "./PageMetaFields.vue";
import HtmlFields from "./HtmlFields.vue";
import { searchCommands, type BlockCommand } from "./commands";
import { groupRichBlocks } from "./richMarkdown";
import {
	joinSource,
	pageMetadata,
	splitSource,
	writePageMetadata,
} from "./source";
import type { BlockKind, PageMetaKey, SourceBlock } from "./source";
import type { AssetRequest } from "./types";
import type { PreviewRange } from "./previewSource";

const props = defineProps<{
	pages: { slug: string; md?: string | null }[];
	slug: string;
	canUpload: boolean;
}>();
const model = defineModel<string>({ required: true });
const emit = defineEmits<{ markdown: []; hover: [PreviewRange | undefined] }>();
const pageOptions = computed(() =>
	props.pages.map((page) => {
		const meta = pageMetadata(page.md ?? "");
		return {
			...meta,
			slug: page.slug,
			label: meta.title ? `${meta.title} — ${page.slug}` : page.slug,
		};
	}),
);

type Block = SourceBlock & { id: number; inserted?: boolean };
let nextId = 0;
const blocks = ref<Block[]>([]);
const metaBlock = computed(() => blocks.value.find((block) => block.fixed));
const isVisible = (block: Block) => !block.fixed && !block.hidden;
const tail = ref("");
const failed = ref(false);
const request = shallowRef<AssetRequest>();
const activeInsert = ref<number>();
const query = ref("");
const dragging = ref<number>();
const over = ref<number>();
let lastOutput: string | undefined;

function load(source: string) {
	try {
		const parsed = splitSource(source);
		blocks.value = groupRichBlocks(parsed.blocks).map((block) => ({
			...block,
			id: nextId++,
		}));
		if (!blocks.value.some(isVisible)) {
			blocks.value.push({
				id: nextId++,
				kind: "text",
				raw: "",
				before: "",
				inserted: true,
			});
		}
		tail.value = parsed.tail;
		failed.value = false;
	} catch {
		failed.value = true;
	}
}
load(model.value);
watch(model, (source) => {
	if (source !== lastOutput) load(source);
});

const serialized = computed(() => {
	const nonEmpty = blocks.value.filter((block) => block.raw);
	const eol = model.value.includes("\r\n") ? "\r\n" : "\n";
	const separated = nonEmpty.map((block, index) => {
		if (!index || !(block.inserted || nonEmpty[index - 1]?.inserted))
			return block;
		const breaks = block.before.match(/\n/g)?.length ?? 0;
		return breaks < 2
			? { ...block, before: eol.repeat(2 - breaks) + block.before }
			: block;
	});
	const output = joinSource(separated, tail.value);
	const first = separated[0];
	if (
		first?.kind === "divider" &&
		first.raw.trim() === "---" &&
		/^---[ \t]*\r?\n[\s\S]*?^---[ \t]*\r?$/m.test(output)
	) {
		return [{ ...first, raw: "***" }, ...separated.slice(1)];
	}
	return separated;
});

function commit() {
	lastOutput = joinSource(serialized.value, tail.value);
	if (lastOutput !== model.value) model.value = lastOutput;
}

const hover = shallowRef<{ block: Block; child?: number }>();
const previewRange = computed<PreviewRange | undefined>(() => {
	if (!hover.value) return undefined;
	const { block, child } = hover.value;
	let start = 0;
	for (const part of serialized.value) {
		start += part.before.length;
		if (part.id === block.id) {
			if (child != null) {
				for (const [i, piece] of splitSource(
					part.raw,
				).blocks.entries()) {
					start += piece.before.length;
					if (i === child)
						return { start, end: start + piece.raw.length };
					start += piece.raw.length;
				}
				return undefined;
			}
			return { start, end: start + part.raw.length };
		}
		start += part.raw.length;
	}
	return undefined;
});
watch(previewRange, (range) => emit("hover", range));
onBeforeUnmount(() => emit("hover", undefined));

function hoverBlock(event: PointerEvent, block: Block) {
	if (event.pointerType === "touch" || !(event.target instanceof Element))
		return;
	const rich = event.target.closest(".tiptap");
	const unit =
		rich &&
		Array.from(rich.children).find((node) =>
			node.contains(event.target as Element),
		);
	const child =
		unit && rich
			? Array.from(rich.children)
					.filter(
						(node) =>
							!node.matches(
								"p:has(> br.ProseMirror-trailingBreak:only-child)",
							) || node.textContent,
					)
					.indexOf(unit)
			: undefined;
	if (hover.value?.block !== block || hover.value?.child !== child)
		hover.value = { block, child };
}
function update(block: Block, value: string) {
	if (!blocks.value.includes(block) || block.raw === value) return;
	block.raw = value;
	commit();
}

function editMeta(key: PageMetaKey, value: string) {
	if (metaBlock.value) {
		const updated = writePageMetadata(metaBlock.value.raw, key, value);
		if (updated != null) update(metaBlock.value, updated);
	} else if (value) {
		const eol = model.value.includes("\r\n") ? "\r\n" : "\n";
		const raw = writePageMetadata(`---${eol}---`, key, value);
		if (!raw) return;
		blocks.value.unshift({
			id: nextId++,
			kind: "raw",
			raw,
			before: "",
			fixed: true,
			inserted: true,
		});
		commit();
	}
}

const labels: Record<BlockKind, string> = {
	text: "Текст",
	divider: "Разделитель",
	document: "Документ",
	"article-list": "Карточки новостей",
	"image-carousel": "Карусель изображений",
	docs: "Папка документов",
	"html-image": "Изображение",
	"html-link": "Ссылка",
	raw: "Блок Markdown",
};
const choices = computed(() => searchCommands(query.value));

function openInsert(index: number) {
	activeInsert.value = index;
	query.value = "";
}
function insert(index: number, kind: BlockKind, raw: string, focus = true) {
	const eol = model.value.includes("\r\n") ? "\r\n" : "\n";
	const item = {
		id: nextId++,
		kind,
		raw: raw.replace(/\r?\n/g, eol),
		before: index ? eol + eol : "",
		inserted: true,
	};
	blocks.value.splice(index, 0, item);
	commit();
	if (focus)
		nextTick(() =>
			document
				.querySelector<HTMLElement>(
					`[data-visual-block="${item.id}"] .tiptap`,
				)
				?.focus(),
		);
}

function add(
	item: BlockCommand,
	index = activeInsert.value ?? blocks.value.length,
	right = "",
) {
	activeInsert.value = undefined;
	if (right) insert(index, "text", right, false);
	if (item.asset) {
		request.value = {
			kind: "image",
			path: "/pics",
			apply: ([asset]) => {
				if (asset)
					insert(
						index,
						"text",
						`![${asset.name.replace(/[\\[\]]/g, "\\$&")}](<${asset.url}>)`,
					);
			},
		};
	} else insert(index, item.kind, item.raw);
}

function remove(index: number) {
	blocks.value.splice(index, 1);
	commit();
}

function neighbor(index: number, step: number) {
	for (let i = index + step; i >= 0 && i < blocks.value.length; i += step) {
		if (isVisible(blocks.value[i]!)) return i;
	}
	return -1;
}

function move(from: number, to: number) {
	const positions = blocks.value.flatMap((block, index) =>
		isVisible(block) ? [index] : [],
	);
	const start = positions.indexOf(from);
	const end = positions.indexOf(to);
	if (start === end || start < 0 || end < 0) return;
	const visible = positions.map((index) => blocks.value[index]!);
	const separators = visible.map((block) => block.before);
	const [item] = visible.splice(start, 1);
	visible.splice(end, 0, item!);
	positions.forEach((index, i) => {
		visible[i]!.before = separators[i]!;
		if (
			visible[i] !== blocks.value[index] &&
			visible[i]!.kind === "divider"
		)
			visible[i]!.inserted = true;
		blocks.value[index] = visible[i]!;
	});
	commit();
}
function drop(to: number) {
	if (dragging.value != null) move(dragging.value, to);
	dragging.value = over.value = undefined;
}
</script>

<template>
	<div
		class="min-h-80 flex-1 overflow-auto border-t border-gray-200 p-3 dark:border-gray-800"
	>
		<UAlert
			v-if="failed"
			color="red"
			title="Не удалось разобрать Markdown. Исходный текст не изменён."
		>
			<template #description
				><UButton variant="ghost" @click="emit('markdown')"
					>Открыть Markdown</UButton
				></template
			>
		</UAlert>
		<template v-else>
			<PageMetaFields
				:raw="metaBlock?.raw ?? ''"
				@edit="editMeta"
				@markdown="emit('markdown')"
			/>
			<p class="mb-3 text-xs text-gray-500">
				Вводите текст прямо на странице. Нажмите / в пустой строке,
				чтобы выбрать формат.
			</p>
			<template v-for="(block, index) in blocks" :key="block.id">
				<article
					v-if="isVisible(block)"
					:key="block.id"
					:data-visual-block="block.id"
					class="group mb-1 flex gap-1 rounded border border-transparent p-1 hover:border-gray-200 dark:hover:border-gray-700"
					:class="{
						'border-primary-500':
							over === index && dragging !== index,
					}"
					@pointerover="hoverBlock($event, block)"
					@pointerleave="hover = undefined"
					@dragover="
						(event) => {
							if (dragging != null && !block.fixed) {
								event.preventDefault();
								over = index;
							}
						}
					"
					@drop.prevent="drop(index)"
				>
					<div class="flex shrink-0 flex-col">
						<UButton
							v-if="block.kind !== 'raw'"
							variant="ghost"
							size="2xs"
							color="red"
							icon="i-heroicons-trash-20-solid"
							aria-label="Удалить блок"
							title="Удалить блок"
							@click="remove(index)"
						/>
						<details v-if="!block.fixed" class="relative">
							<summary
								:draggable="true"
								class="cursor-grab list-none rounded px-1 text-center text-sm text-gray-500"
								aria-label="Переместить блок или открыть меню"
								@dragstart="
									(event) => {
										dragging = index;
										event.dataTransfer?.setData(
											'text/plain',
											'',
										);
									}
								"
								@dragend="dragging = over = undefined"
							>
								⠿
							</summary>
							<div
								class="absolute left-0 z-10 grid min-w-32 rounded border bg-white p-1 shadow dark:border-gray-700 dark:bg-gray-900"
							>
								<UButton
									variant="ghost"
									size="xs"
									:disabled="neighbor(index, -1) < 0"
									@click="move(index, neighbor(index, -1))"
									>Выше</UButton
								>
								<UButton
									variant="ghost"
									size="xs"
									:disabled="neighbor(index, 1) < 0"
									@click="move(index, neighbor(index, 1))"
									>Ниже</UButton
								>
								<UButton
									v-if="block.kind !== 'raw'"
									variant="ghost"
									size="xs"
									@click="
										insert(index + 1, block.kind, block.raw)
									"
									>Дублировать</UButton
								>
							</div>
						</details>
					</div>
					<div class="min-w-0 flex-1">
						<RichBlock
							v-if="block.kind === 'text'"
							:model-value="block.raw"
							:pages="pageOptions"
							@update:model-value="update(block, $event)"
							@insert="
								(item, right) => add(item, index + 1, right)
							"
						/>
						<div
							v-else-if="block.kind === 'divider'"
							class="my-1 flex items-center gap-3 rounded bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300"
							role="separator"
							aria-label="Разделитель"
						>
							<span
								class="h-px flex-1 bg-gray-400 dark:bg-gray-500"
								aria-hidden="true"
							/>
							<span aria-hidden="true">Разделитель</span>
							<span
								class="h-px flex-1 bg-gray-400 dark:bg-gray-500"
								aria-hidden="true"
							/>
						</div>
						<HtmlFields
							v-else-if="
								block.kind === 'html-image' ||
								block.kind === 'html-link'
							"
							:model-value="block.raw"
							@update:model-value="update(block, $event)"
							@markdown="emit('markdown')"
						/>
						<details
							v-else
							class="rounded bg-gray-50 p-2 dark:bg-gray-900"
							:open="
								(!block.fixed && block.kind !== 'raw') ||
								undefined
							"
						>
							<summary class="cursor-pointer text-sm font-medium">
								{{
									block.fixed
										? "Метаданные страницы"
										: labels[block.kind]
								}}
							</summary>
							<div class="mt-2">
								<MdcFields
									:kind="block.kind"
									:pages="pageOptions"
									:model-value="block.raw"
									@update:model-value="update(block, $event)"
									@pick="request = $event"
									@markdown="emit('markdown')"
								/>
							</div>
						</details>
					</div>
				</article>
				<div
					v-if="isVisible(block)"
					class="my-1 flex justify-center"
					role="group"
					aria-label="Вставка после блока"
				>
					<UButton
						variant="ghost"
						size="2xs"
						icon="i-heroicons-plus-20-solid"
						aria-label="Вставить блок ниже"
						title="Вставить блок ниже"
						@click="openInsert(index + 1)"
					/>
				</div>
			</template>
			<UButton
				v-if="!blocks.some(isVisible)"
				icon="i-heroicons-plus-20-solid"
				variant="ghost"
				@click="openInsert(blocks.length)"
				>Добавить блок</UButton
			>
		</template>
		<UModal
			:model-value="activeInsert != null"
			@update:model-value="!$event && (activeInsert = undefined)"
		>
			<UCard>
				<template #header>Добавить блок</template>
				<form @submit.prevent="choices[0] && add(choices[0])">
					<UInput
						v-model="query"
						autofocus
						placeholder="Найти блок…"
						aria-label="Найти блок"
					/>
					<div class="mt-2 grid max-h-72 overflow-auto">
						<UButton
							v-for="item in choices"
							:key="item.label"
							variant="ghost"
							@click="add(item)"
							>{{ item.label }}</UButton
						>
						<p
							v-if="!choices.length"
							class="p-2 text-sm text-gray-500"
						>
							Блоки не найдены
						</p>
					</div>
				</form>
			</UCard>
		</UModal>
		<AssetPicker
			v-if="request"
			:kind="request.kind"
			:initial-path="request.path ?? '/'"
			:multiple="request.multiple"
			:can-upload="canUpload"
			@close="request = undefined"
			@select="
				(assets) => {
					request?.apply(assets);
					request = undefined;
				}
			"
		/>
	</div>
</template>
