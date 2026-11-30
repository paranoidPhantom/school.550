<script setup lang="ts">
import { isAlias, isMap, isSeq } from "yaml";
import {
	isSafeDocumentLabel,
	listYaml,
	readContainer,
	readFolder,
	writeFolder,
} from "./source";
import type { BlockKind } from "./source";
import { localAssetPath } from "./assets";
import PageLink from "./PageLink.vue";
import type { AssetRequest, PageOption } from "./types";

defineProps<{ kind: BlockKind; pages: PageOption[] }>();
const model = defineModel<string>({ required: true });
const emit = defineEmits<{ pick: [AssetRequest]; markdown: [] }>();
const base = (useRuntimeConfig().public.file_server_url as string) || "";
const source = computed(() => readContainer(model.value));
const rawText = (value: unknown) =>
	typeof value === "string"
		? value
		: typeof value === "number"
			? String(value)
			: "";
const resource = computed(() => rawText(source.value?.doc.get("resource")));
const customServer = computed(() => rawText(source.value?.doc.get("server")));
const label = computed(() => source.value?.slot.replace(/\r?\n$/, "") ?? "");
const labelDraft = ref(label.value);
watch(label, (value) => {
	labelDraft.value = value;
});
const labelError = computed(() =>
	isSafeDocumentLabel(labelDraft.value)
		? undefined
		: "Подпись не может содержать строки с разметкой MDC (:: или #default). Уберите разметку и попробуйте снова.",
);
const articles = computed(
	() =>
		listYaml(model.value, "articles") as
			| Record<string, unknown>[]
			| undefined,
);
const images = computed(
	() => listYaml(model.value, "images") as string[] | undefined,
);
const validArticles = computed(() => {
	const seq = source.value?.doc.get("articles", true);
	return (
		isSeq(seq) &&
		!seq.items.some(isAlias) &&
		articles.value?.every(
			(item) => item && typeof item === "object" && !Array.isArray(item),
		)
	);
});
const validImages = computed(() =>
	images.value?.every((item) => typeof item === "string"),
);
const safeLabel = computed(() => isSafeDocumentLabel(label.value));

function set(path: (string | number)[], value: string) {
	const parsed = readContainer(model.value);
	if (parsed && rawText(parsed.doc.getIn(path)) !== value)
		model.value = parsed.writeScalar(path, value);
}

function mutate(
	key: string,
	fn: (
		items: unknown[],
		parsed: NonNullable<ReturnType<typeof readContainer>>,
	) => void,
) {
	const parsed = readContainer(model.value);
	const seq = parsed?.doc.get(key, true);
	if (!parsed || !isSeq(seq)) return;
	fn(seq.items, parsed);
	model.value = parsed.write();
}

function move(key: string, index: number, step: number) {
	mutate(key, (items) => {
		if (index + step < 0 || index + step >= items.length) return;
		const [item] = items.splice(index, 1);
		items.splice(index + step, 0, item);
	});
}

function setLabel(text: string) {
	labelDraft.value = text;
	if (!labelError.value && text !== label.value && source.value)
		model.value = source.value.writeLabel(text);
}

function parent(path?: string) {
	return path?.slice(0, path.lastIndexOf("/")) || "/";
}
function documentAsset() {
	const previous = model.value;
	emit("pick", {
		kind: "file",
		path: resource.value
			? parent(`/${resource.value.replace(/^\/+/, "")}`)
			: "/documents",
		apply: ([asset]) => {
			if (!asset || model.value !== previous) return;
			const updated = source.value?.writeScalar(
				["resource"],
				asset.path.replace(/^\/+/, ""),
			);
			if (!updated) return;
			model.value = !label.value.trim()
				? (readContainer(updated)?.writeLabel(
						asset.name
							.replace(/\.[^.]+$/, "")
							.replace(/[\\`*_[\]{}<>]/g, "\\$&"),
					) ?? updated)
				: updated;
		},
	});
}

function articleAsset(index: number) {
	const previous = model.value;
	const current = rawText(articles.value?.[index]?.image);
	const sibling = articles.value
		?.map((item) => localAssetPath(rawText(item.image), base))
		.find(Boolean);
	emit("pick", {
		kind: "image",
		path: parent(localAssetPath(current, base) ?? sibling ?? "/news/image"),
		apply: ([asset]) => {
			if (asset && model.value === previous)
				set(["articles", index, "image"], asset.url);
		},
	});
}

function pageLink(index: number, page: PageOption) {
	let next = model.value;
	const card = articles.value?.[index];
	for (const [key, value] of [
		["to", page.slug],
		["title", !rawText(card?.title).trim() ? page.title : undefined],
		[
			"description",
			!rawText(card?.description).trim() ? page.description : undefined,
		],
	]) {
		if (key && value)
			next =
				readContainer(next)?.writeScalar(
					["articles", index, key],
					value,
				) ?? next;
	}
	model.value = next;
}

function carouselAssets(index?: number) {
	const previous = model.value;
	const path = localAssetPath(images.value?.[index ?? 0] ?? "", base);
	emit("pick", {
		kind: "image",
		path: parent(path ?? "/pics/image"),
		multiple: index == null,
		apply: (assets) => {
			if (model.value !== previous || !assets.length) return;
			if (index != null) set(["images", index], assets[0]!.url);
			else
				mutate("images", (items, parsed) =>
					items.push(
						...assets.map((asset) =>
							parsed.doc.createNode(asset.url),
						),
					),
				);
		},
	});
}

function folderAsset() {
	const previous = model.value;
	emit("pick", {
		kind: "folder",
		path: readFolder(previous) || "/documents",
		apply: ([asset]) => {
			if (asset && model.value === previous)
				model.value = writeFolder(previous, asset.path);
		},
	});
}

function thumbnail(url: unknown) {
	return typeof url === "string" && /^(https?:\/\/|\/(?!\/))/i.test(url)
		? url
		: undefined;
}
</script>

<template>
	<div class="space-y-3">
		<template v-if="kind === 'document' && source && safeLabel">
			<UFormGroup label="Подпись документа" :error="labelError">
				<UTextarea
					:model-value="labelDraft"
					autoresize
					@update:model-value="setLabel"
				/>
			</UFormGroup>
			<UFormGroup label="Путь к файлу">
				<div class="flex gap-2">
					<UInput
						:model-value="resource"
						class="min-w-0 flex-1"
						@update:model-value="set(['resource'], $event)"
					/>
					<UButton
						v-if="
							!customServer ||
							customServer.replace(/\/+$/, '') ===
								base.replace(/\/+$/, '')
						"
						variant="soft"
						@click="documentAsset"
						>Выбрать файл</UButton
					>
				</div>
				<p v-if="customServer" class="text-xs text-gray-500">
					Сервер: {{ customServer }}
				</p>
			</UFormGroup>
		</template>
		<template v-else-if="kind === 'article-list' && validArticles">
			<details
				v-for="(card, index) in articles"
				:key="index"
				class="rounded border p-2 dark:border-gray-700"
				:open="!card.title || undefined"
			>
				<summary class="cursor-pointer">
					<img
						v-if="thumbnail(card.image)"
						:src="thumbnail(card.image)"
						alt=""
						loading="lazy"
						class="mr-2 inline-block h-8 w-12 rounded object-cover"
					>
					{{ card.title || "Новая карточка" }}
					<span v-if="card.date" class="text-xs text-gray-500"
						>· {{ card.date }}</span
					>
				</summary>
				<div class="mt-3 space-y-2">
					<UFormGroup label="Заголовок"
						><UInput
							:model-value="rawText(card.title)"
							@update:model-value="
								set(['articles', index, 'title'], $event)
							"
					/></UFormGroup>
					<UFormGroup label="Описание"
						><UTextarea
							:model-value="rawText(card.description)"
							autoresize
							@update:model-value="
								set(['articles', index, 'description'], $event)
							"
					/></UFormGroup>
					<UFormGroup label="Ссылка"
						><PageLink
							:model-value="rawText(card.to)"
							:pages="pages"
							@update:model-value="
								set(['articles', index, 'to'], $event)
							"
							@page="pageLink(index, $event)"
					/></UFormGroup>
					<UFormGroup label="Обложка">
						<div class="flex gap-2">
							<UInput
								:model-value="rawText(card.image)"
								class="min-w-0 flex-1"
								@update:model-value="
									set(['articles', index, 'image'], $event)
								"
							/><UButton
								variant="soft"
								@click="articleAsset(index)"
								>Выбрать</UButton
							>
						</div>
					</UFormGroup>
					<div class="flex flex-wrap gap-2">
						<UFormGroup label="Дата"
							><UInput
								:model-value="rawText(card.date)"
								placeholder="ДД.ММ.ГГГГ"
								@update:model-value="
									set(['articles', index, 'date'], $event)
								"
						/></UFormGroup>
						<UFormGroup label="Высота"
							><UInput
								:model-value="rawText(card.customHeight)"
								placeholder="350px"
								@update:model-value="
									set(
										['articles', index, 'customHeight'],
										$event,
									)
								"
						/></UFormGroup>
					</div>
					<div class="flex flex-wrap gap-1">
						<UButton
							variant="ghost"
							size="xs"
							:disabled="index === 0"
							@click="move('articles', index, -1)"
							>Выше</UButton
						>
						<UButton
							variant="ghost"
							size="xs"
							:disabled="index === articles!.length - 1"
							@click="move('articles', index, 1)"
							>Ниже</UButton
						>
						<UButton
							variant="ghost"
							size="xs"
							@click="
								mutate('articles', (items) => {
									const node = items[index];
									if (isMap(node))
										items.splice(
											index + 1,
											0,
											node.clone(),
										);
								})
							"
							>Дублировать</UButton
						>
						<UButton
							variant="ghost"
							color="red"
							size="xs"
							@click="
								mutate('articles', (items) =>
									items.splice(index, 1),
								)
							"
							>Удалить карточку</UButton
						>
					</div>
				</div>
			</details>
			<UButton
				variant="soft"
				@click="
					mutate('articles', (items, parsed) =>
						items.unshift(
							parsed.doc.createNode({
								title: '',
								image: '',
								date: '',
								customHeight: '350px',
								to: '',
							}),
						),
					)
				"
				>Добавить карточку</UButton
			>
		</template>
		<template v-else-if="kind === 'image-carousel' && validImages">
			<div
				v-for="(image, index) in images"
				:key="index"
				class="flex flex-wrap items-center gap-1"
			>
				<img
					v-if="thumbnail(image)"
					:src="thumbnail(image)"
					alt=""
					loading="lazy"
					class="h-10 w-14 rounded object-cover"
				>
				<UInput
					:model-value="image"
					class="min-w-28 flex-1"
					:aria-label="`Адрес изображения ${index + 1}`"
					@update:model-value="set(['images', index], $event)"
				/>
				<UButton
					variant="ghost"
					size="xs"
					@click="carouselAssets(index)"
					>Заменить</UButton
				>
				<UButton
					variant="ghost"
					size="xs"
					:disabled="index === 0"
					@click="move('images', index, -1)"
					>Выше</UButton
				>
				<UButton
					variant="ghost"
					size="xs"
					:disabled="index === images!.length - 1"
					@click="move('images', index, 1)"
					>Ниже</UButton
				>
				<UButton
					variant="ghost"
					size="xs"
					color="red"
					@click="mutate('images', (items) => items.splice(index, 1))"
					>Удалить</UButton
				>
			</div>
			<UButton variant="soft" @click="carouselAssets()"
				>Добавить изображения</UButton
			>
			<UButton
				variant="ghost"
				@click="
					mutate('images', (items, parsed) =>
						items.push(parsed.doc.createNode('')),
					)
				"
				>Добавить по адресу</UButton
			>
		</template>
		<template v-else-if="kind === 'docs'">
			<UFormGroup label="Папка с документами">
				<div class="flex gap-2">
					<UInput
						:model-value="readFolder(model)"
						class="min-w-0 flex-1"
						@update:model-value="model = writeFolder(model, $event)"
					/><UButton variant="soft" @click="folderAsset"
						>Выбрать папку</UButton
					>
				</div>
			</UFormGroup>
		</template>
		<template v-else>
			<p class="text-sm text-gray-500">
				Этот блок сохранён без изменений. Его можно отредактировать в
				Markdown.
			</p>
			<pre
				class="max-h-24 overflow-auto whitespace-pre-wrap break-all text-xs"
				>{{ model }}</pre
			>
			<UButton variant="ghost" size="xs" @click="emit('markdown')"
				>Редактировать в Markdown</UButton
			>
		</template>
	</div>
</template>
