<script setup lang="ts">
import {
	availableName,
	compatibleName,
	encodedPath,
	filePath,
	isImage,
	isPdf,
} from "./assets";
import type { Asset, AssetKind, DirectoryEntry } from "./assets";
import AssetPreview from "./AssetPreview.vue";

const props = defineProps<{
	kind: AssetKind;
	initialPath: string;
	canUpload: boolean;
	multiple?: boolean;
}>();
const emit = defineEmits<{ select: [Asset[]]; close: [] }>();
const base =
	(useRuntimeConfig().public.file_server_url as string | undefined)?.replace(
		/\/+$/,
		"",
	) ?? "";
const path = ref("/");
try {
	path.value = filePath(props.initialPath);
} catch {
	/* use root */
}
const locationInput = ref(path.value);
const filter = ref("");
const directories = reactive(new Map<string, DirectoryEntry[]>());
const loading = reactive(new Set<string>());
const errors = reactive(new Set<string>());
const expanded = reactive(new Set<string>());
const selected = ref<Asset[]>([]);
const pdf = shallowRef<Asset>();
const status = computed(() =>
	directories.has(path.value)
		? "ready"
		: errors.has(path.value)
			? "error"
			: "pending",
);
const busy = ref(false);
const message = ref("");
const newFolder = ref("");
const fileInput = ref<HTMLInputElement>();
const dragDepth = ref(0);
const canDrop = computed(
	() => props.canUpload && !!base && status.value === "ready" && !busy.value,
);

function asset(path: string): Asset {
	return {
		path,
		url: path ? base + encodedPath(path) : "",
		name: path.split("/").at(-1) || "/",
	};
}

const childPath = (folder: string, name: string) =>
	`${folder === "/" ? "" : folder}/${name}`;
const here = (name: string) => childPath(path.value, name);
const list = (folder: string) =>
	$fetch<DirectoryEntry[]>(`${base}/list${encodedPath(folder)}`);
async function load(folder: string, force = false) {
	if (!base || loading.has(folder) || (!force && directories.has(folder)))
		return;
	loading.add(folder);
	errors.delete(folder);
	try {
		directories.set(folder, await list(folder));
	} catch {
		errors.add(folder);
	} finally {
		loading.delete(folder);
	}
}

function reveal(folder: string) {
	let parent = "/";
	expanded.add(parent);
	void load(parent);
	for (const segment of folder.split("/").filter(Boolean)) {
		parent = childPath(parent, segment);
		expanded.add(parent);
		void load(parent);
	}
}
onMounted(() => reveal(path.value));

function visit(folder: string) {
	try {
		path.value = filePath(folder);
		pdf.value = undefined;
		locationInput.value = path.value;
		filter.value = "";
		message.value = "";
		reveal(path.value);
	} catch (error) {
		message.value = (error as Error).message;
	}
}

function toggle(folder: string) {
	if (expanded.delete(folder)) return;
	expanded.add(folder);
	void load(folder);
}

function pick(item: Asset) {
	if (!props.multiple) return emit("select", [item]);
	const index = selected.value.findIndex((entry) => entry.path === item.path);
	if (index < 0) selected.value.push(item);
	else selected.value.splice(index, 1);
}

const matches = (name: string) =>
	name.toLocaleLowerCase("ru").includes(filter.value.toLocaleLowerCase("ru"));
function directoryEntries(folder: string) {
	return (directories.get(folder) ?? [])
		.filter((entry) => {
			try {
				return compatibleName(entry.name) === entry.name;
			} catch {
				return false;
			}
		})
		.sort((a, b) => a.name.localeCompare(b.name, "ru"));
}
const tree = computed(() => {
	const rows: { path: string; name: string; depth: number }[] = [];
	function branch(folder: string, name: string, depth: number) {
		rows.push({ path: folder, name, depth });
		if (!expanded.has(folder)) return;
		for (const entry of directoryEntries(folder)) {
			if (entry.isDirectory)
				branch(childPath(folder, entry.name), entry.name, depth + 1);
		}
	}
	branch("/", "Все папки", 0);
	return rows;
});
const visible = computed(() =>
	directoryEntries(path.value)
		.filter(
			(entry) =>
				!entry.isDirectory &&
				matches(entry.name) &&
				(props.kind !== "image" || isImage(entry.name)),
		)
		.map((entry) => asset(here(entry.name))),
);
const isSelected = (item: Asset) =>
	selected.value.some((entry) => entry.path === item.path);
const isFileDrag = (event: DragEvent) =>
	event.dataTransfer?.types.includes("Files");
function dragEnter(event: DragEvent) {
	if (isFileDrag(event)) dragDepth.value++;
}
function dragOver(event: DragEvent) {
	if (isFileDrag(event) && event.dataTransfer)
		event.dataTransfer.dropEffect = canDrop.value ? "copy" : "none";
}
function drop(event: DragEvent) {
	dragDepth.value = 0;
	if (canDrop.value) void upload(Array.from(event.dataTransfer?.files ?? []));
}

async function write(url: string, body?: FormData) {
	// Request a fresh token rather than retrying an upload that may have succeeded.
	const token = await $fetch<string>("/api/auth/fstoken");
	return $fetch(url, { method: "POST", body, headers: { fstoken: token } });
}

function selectFiles(event: Event) {
	const input = event.target as HTMLInputElement;
	const files = Array.from(input.files ?? []);
	input.value = "";
	void upload(files);
}

async function upload(files: File[]) {
	if (
		!files.length ||
		busy.value ||
		status.value !== "ready" ||
		!base ||
		!props.canUpload
	)
		return;
	if (files.length > 1 && !props.multiple && props.kind !== "folder") {
		message.value = "Для этого поля можно загрузить только один файл.";
		return;
	}
	busy.value = true;
	message.value = "";
	try {
		const folder = path.value;
		if (
			files.some(
				(file) =>
					props.kind === "image" &&
					(!file.type.startsWith("image/") || !isImage(file.name)),
			)
		) {
			throw new Error("Выберите файлы изображений");
		}
		// Keep both on collisions. A unique suffix on collided names also avoids concurrent replacements.
		const occupied = new Set((await list(folder)).map((item) => item.name));
		const data = new FormData();
		const batch = files.map((file) => {
			const name = compatibleName(file.name);
			const dot = name.lastIndexOf(".");
			const suffix = crypto.randomUUID().slice(0, 8);
			const unique = occupied.has(name)
				? `${dot > 0 ? name.slice(0, dot) : name}-${suffix}${dot > 0 ? name.slice(dot) : ""}`
				: name;
			const finalName = availableName(unique, occupied);
			data.append("files", file, finalName);
			return asset(here(finalName));
		});
		await write(`${base}${encodedPath(folder)}`, data);
		const confirmed = await list(folder);
		if (
			batch.some(
				(item) =>
					!confirmed.some(
						(entry) =>
							!entry.isDirectory && entry.name === item.name,
					),
			)
		) {
			throw new Error("Файловый сервер не подтвердил загрузку");
		}
		directories.set(folder, confirmed);
		if (props.kind === "folder")
			message.value = "Файлы загружены в эту папку";
		else emit("select", [...selected.value, ...batch]);
	} catch (error) {
		message.value = `Не удалось загрузить файл: ${(error as Error).message}`;
		await load(path.value, true);
	} finally {
		busy.value = false;
	}
}

async function createFolder() {
	if (!newFolder.value.trim() || busy.value || !base || !props.canUpload)
		return;
	busy.value = true;
	try {
		const target = here(compatibleName(newFolder.value));
		await write(`${base}/directory${encodedPath(target)}`);
		directories.set(target, await list(target));
		void load(path.value, true);
		newFolder.value = "";
		visit(target);
	} catch {
		message.value = "Не удалось создать папку";
	} finally {
		busy.value = false;
	}
}
</script>

<template>
	<UModal
		:model-value="true"
		:prevent-close="busy"
		:ui="{ width: 'sm:max-w-4xl' }"
		@update:model-value="!$event && emit('close')"
	>
		<UCard>
			<template #header>{{
				kind === "folder"
					? "Выбор папки"
					: kind === "image"
						? "Выбор изображения"
						: "Выбор файла"
			}}</template>
			<form class="flex gap-2" @submit.prevent="visit(locationInput)">
				<UInput
					v-model="locationInput"
					class="min-w-0 flex-1"
					aria-label="Путь к папке"
					:disabled="busy"
				/>
				<UButton type="submit" :disabled="busy || !base"
					>Перейти</UButton
				>
				<UButton
					:disabled="busy || path === '/'"
					@click="visit(path.slice(0, path.lastIndexOf('/')) || '/')"
					>Выше</UButton
				>
			</form>
			<p v-if="!base" class="mt-2 text-sm">
				Файловый сервер не настроен.
			</p>
			<div
				v-else
				class="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
			>
				<nav
					aria-label="Дерево папок"
					class="max-h-40 overflow-auto rounded border p-1 sm:max-h-80 dark:border-gray-800"
				>
					<ul>
						<li
							v-for="folder in tree"
							:key="folder.path"
							class="flex items-center gap-1"
							:style="{
								paddingInlineStart: `${folder.depth * 0.85}rem`,
							}"
						>
							<UButton
								size="2xs"
								variant="ghost"
								:disabled="busy"
								:aria-expanded="expanded.has(folder.path)"
								:aria-label="`${expanded.has(folder.path) ? 'Свернуть' : 'Развернуть'}: ${folder.name}`"
								:icon="
									expanded.has(folder.path)
										? 'i-heroicons-chevron-down'
										: 'i-heroicons-chevron-right'
								"
								@click="toggle(folder.path)"
							/>
							<button
								type="button"
								class="min-w-0 flex-1 truncate rounded px-1 py-1.5 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-800"
								:class="{
									'bg-primary-50 text-primary-700 dark:bg-primary-950 dark:text-primary-300':
										folder.path === path,
								}"
								:aria-current="
									folder.path === path
										? 'location'
										: undefined
								"
								:title="folder.path"
								:disabled="busy"
								@click="visit(folder.path)"
							>
								<UIcon
									:name="
										expanded.has(folder.path)
											? 'i-heroicons-folder-open'
											: 'i-heroicons-folder'
									"
									class="mr-1 align-text-bottom"
									aria-hidden="true"
								/>{{ folder.name }}
							</button>
						</li>
					</ul>
				</nav>
				<section aria-label="Содержимое папки" class="min-w-0">
					<UInput
						v-if="kind !== 'folder'"
						v-model="filter"
						aria-label="Поиск в открытой папке"
						placeholder="Поиск в открытой папке"
						class="mb-2"
					/>
					<div
						class="relative min-h-28 rounded border border-dashed p-2 dark:border-gray-700"
						@dragenter.prevent="dragEnter"
						@dragover.prevent="dragOver"
						@dragleave.prevent="
							dragDepth = Math.max(0, dragDepth - 1)
						"
						@drop.prevent="drop"
					>
						<div
							v-if="canDrop && dragDepth"
							class="border-primary-500 bg-primary-50/95 pointer-events-none absolute inset-0 z-10 grid place-items-center rounded border-2 p-2 text-center text-sm font-medium dark:bg-gray-900/95"
						>
							Отпустите файлы, чтобы загрузить в {{ path }}
						</div>
						<p
							v-if="status === 'pending'"
							class="text-sm"
							role="status"
						>
							Загрузка папки…
						</p>
						<p
							v-else-if="status === 'error'"
							class="text-sm"
							role="status"
						>
							Не удалось открыть папку. Проверьте путь или
							выберите другую папку.
						</p>
						<p
							v-else-if="kind === 'folder'"
							class="break-all text-sm"
						>
							Выбрана папка: {{ path }}
						</p>
						<p v-else-if="!visible.length" class="text-sm">
							Нет подходящих файлов
						</p>
						<ul
							v-else
							class="grid max-h-64 grid-cols-2 gap-2 overflow-auto p-1 sm:grid-cols-3"
						>
							<li
								v-for="item in visible"
								:key="item.path"
								class="min-w-0"
							>
								<button
									type="button"
									class="w-full rounded p-1 text-left hover:bg-gray-100 dark:hover:bg-gray-800"
									:class="{
										'ring-primary-500 ring-2 ring-inset':
											isSelected(item),
									}"
									:aria-pressed="
										multiple ? isSelected(item) : undefined
									"
									:disabled="busy"
									:title="item.name"
									@click="pick(item)"
								>
									<AssetPreview :item="item" />
									<span class="mt-1 block truncate text-xs"
										>{{ isSelected(item) ? "✓ " : ""
										}}{{ item.name }}</span
									>
								</button>
								<UButton
									v-if="isPdf(item.name)"
									size="xs"
									variant="ghost"
									icon="i-heroicons-eye"
									:disabled="busy"
									:aria-label="`Предпросмотр PDF: ${item.name}`"
									:aria-pressed="pdf?.path === item.path"
									@click="
										pdf =
											pdf?.path === item.path
												? undefined
												: item
									"
									>Предпросмотр PDF</UButton
								>
							</li>
						</ul>
						<div
							v-if="canUpload"
							class="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-500"
						>
							<input
								ref="fileInput"
								class="hidden"
								type="file"
								:multiple="multiple || kind === 'folder'"
								:accept="
									kind === 'image' ? 'image/*' : undefined
								"
								@change="selectFiles"
							>
							<UButton
								size="xs"
								variant="soft"
								:disabled="!canDrop"
								@click="fileInput?.click()"
								>Загрузить</UButton
							>
							<span role="status">{{
								busy
									? "Операция выполняется…"
									: "Перетащите файлы сюда. Они сохраняются сразу."
							}}</span>
						</div>
					</div>
				</section>
			</div>
			<section
				v-if="pdf"
				aria-label="Предпросмотр PDF"
				class="mt-3 space-y-2 rounded border p-2 dark:border-gray-700"
			>
				<div class="flex flex-wrap items-center gap-2">
					<p class="min-w-0 flex-1 break-all text-sm font-medium">
						{{ pdf.name }}
					</p>
					<UButton
						size="xs"
						variant="ghost"
						:to="pdf.url"
						target="_blank"
						rel="noopener noreferrer"
						>Открыть в новой вкладке</UButton
					>
					<UButton
						size="xs"
						variant="soft"
						:disabled="busy"
						@click="pick(pdf)"
						>Выбрать файл</UButton
					>
					<UButton
						size="xs"
						variant="ghost"
						aria-label="Закрыть предпросмотр"
						icon="i-heroicons-x-mark"
						@click="pdf = undefined"
					/>
				</div>
				<iframe
					:key="pdf.path"
					:src="pdf.url"
					:title="`Предпросмотр PDF: ${pdf.name}`"
					class="h-[min(55vh,32rem)] w-full rounded border dark:border-gray-700"
				/>
			</section>
			<div
				v-if="canUpload && base"
				class="mt-3 space-y-2 border-t pt-3 dark:border-gray-800"
			>
				<form class="flex gap-2" @submit.prevent="createFolder">
					<UInput
						v-model="newFolder"
						placeholder="Имя новой папки"
						class="min-w-0 flex-1"
						:disabled="busy"
					/>
					<UButton
						type="submit"
						:disabled="
							busy || status !== 'ready' || !newFolder.trim()
						"
						>Создать</UButton
					>
				</form>
			</div>
			<p v-if="message" class="mt-2 text-sm" role="status">
				{{ message }}
			</p>
			<template #footer>
				<div class="flex justify-end gap-2">
					<UButton
						variant="ghost"
						:disabled="busy"
						@click="emit('close')"
						>Закрыть</UButton
					>
					<UButton
						v-if="kind === 'folder'"
						:disabled="busy || status !== 'ready' || !base"
						@click="emit('select', [asset(path)])"
						>Выбрать эту папку</UButton
					>
					<UButton
						v-else-if="multiple"
						:disabled="busy || !selected.length"
						@click="emit('select', selected)"
						>Добавить ({{ selected.length }})</UButton
					>
				</div>
			</template>
		</UCard>
	</UModal>
</template>
