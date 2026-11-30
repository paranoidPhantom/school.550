<script lang="ts" setup>
import { parseMarkdown } from "@nuxtjs/mdc/runtime";
import { markPreviewSource, type PreviewRange } from "../visual/previewSource";

defineProps<{ canUploadAttachments?: boolean }>();

const toast = useToast();
const supabase = useSupabaseClient();

const sectionActive = useCookie("admin_section_content");

const pageSlugCookie = useCookie("editing_page_slug");

const loading = ref(false);

const selectedSlug = ref(pageSlugCookie.value ?? "");
const draft = ref("");
const editorMode = ref<"markdown" | "visual">("markdown");

onMounted(() => {
	const key = "admin_content_editor_mode";
	try {
		const saved = localStorage.getItem(key);
		if (saved === "markdown" || saved === "visual") editorMode.value = saved;
	} catch {
		// The editor still works with browser storage disabled.
	}
	watch(editorMode, (mode) => {
		try {
			localStorage.setItem(key, mode);
		} catch {
			// Keep the current mode for this session.
		}
	});
});

const { data: content, refresh: refreshContent } = await useAsyncData(
	"content_list_sb",
	async () => {
		const { data, error } = await supabase.from("content").select("*");
		if (error) throw error;
		return data;
	},
	{
		transform: (data) =>
			data.map((item) => ({
				...item,
				label: item.slug,
			})),
	},
);

const selectedPage = computed(() =>
	content.value?.find((item) => item.slug === selectedSlug.value),
);
const fetchedMD = computed(() => selectedPage.value?.md);

watch(
	[selectedSlug, fetchedMD],
	([slug, md]) => {
		draft.value = md ?? "";
		if (selectedPage.value) pageSlugCookie.value = slug;
	},
	{ immediate: true },
);

const newPageSlug = ref("");

const createNewPage = async () => {
	if (newPageSlug.value === selectedSlug.value) return;
	const slug = newPageSlug.value;
	if (!slug || !slug.startsWith("/")) return;
	loading.value = true;
	try {
		const { error } = await supabase.from("content").insert({
			slug,
		});
		if (error) throw error;
	} catch (error) {
		toast.add({
			title: "Ошибка создания страницы",
			description: (error as Error).message,
			color: "red",
		});
	}
	await refreshContent();
	loading.value = false;
	selectedSlug.value = slug;
};

const savePage = async () => {
	const md = draft.value;
	if (!selectedPage.value || md === (fetchedMD.value ?? "")) return;
	const slug = selectedSlug.value;
	if (!slug.startsWith("/")) return;
	loading.value = true;

	try {
		await $fetch("/api/content", {
			method: "DELETE",
			params: {
				route: slug,
			},
		});
		const { error } = await supabase
			.from("content")
			.update({
				md,
				updated_at: new Date().toISOString(),
			})
			.eq("slug", slug);
		if (error) throw error;
		await refreshContent();
	} catch (error) {
		toast.add({
			title: "Ошибка сохранения страницы",
			description: (error as Error).message,
			color: "red",
		});
	}
	loading.value = false;
};

defineShortcuts({
	meta_s: { handler: savePage, usingInput: true },
	enter: {
		handler: createNewPage,
		usingInput: "content-slug",
	},
});

const promptDelete = async () => {
	if (!selectedPage.value) return;
	const slug = selectedSlug.value;
	toast.add({
		title: "Удалить страницу",
		description: "Вы уверены, что хотите удалить страницу?",
		color: "red",
		actions: [
			{
				label: "Удалить",
				color: "red",
				click: async () => {
					try {
						const { error } = await supabase
							.from("content")
							.delete()
							.eq("slug", slug);
						if (error) throw error;
						await refreshContent();
						toast.add({
							title: "Страница удалена",
							description: "Страница удалена из базы данных",
						});
						if (selectedSlug.value === slug) {
							selectedSlug.value = "";
							pageSlugCookie.value = "";
						}
					} catch (error) {
						toast.add({
							title: "Ошибка удаления страницы",
							description: (error as Error).message,
							color: "red",
						});
					}
				},
			},
		],
	});
};

const colorMode = useColorMode();

const ast = shallowRef<Awaited<ReturnType<typeof parseMarkdown>>>();
const previewError = ref(false);
const previewFormatter = ref<{ $el: HTMLElement }>();
const previewSource = ref<{ slug: string; md: string }>();
const hoveredRange = shallowRef<PreviewRange>();
let highlighted: Element[] = [];

function highlightPreview() {
	for (const node of highlighted) node.classList.remove("manage-preview-highlight");
	highlighted = [];
	const range = hoveredRange.value;
	if (editorMode.value !== "visual" || !range || previewSource.value?.slug !== selectedSlug.value || previewSource.value.md !== draft.value) return;
	for (const node of previewFormatter.value?.$el.querySelectorAll("[data-manage-preview-offset]") ?? []) {
		const offset = Number(node.getAttribute("data-manage-preview-offset"));
		if (offset >= range.start && offset < range.end) {
			node.classList.add("manage-preview-highlight");
			highlighted.push(node);
		}
	}
}

watch([hoveredRange, draft, selectedSlug, editorMode, ast, previewFormatter], highlightPreview, { flush: "post" });

onMounted(() => {
	watch(
		[selectedSlug, draft],
		async ([slug, md], [previousSlug], onCleanup) => {
			let stale = false;
			onCleanup(() => (stale = true));
			previewError.value = false;
			if (slug !== previousSlug || !md) ast.value = undefined;
			if (!md) return;

			try {
				const result = await parseMarkdown(md, {
					configs: [{ unified: { post: (processor) => processor.use(markPreviewSource, md.length) } }],
				});
				if (!stale) {
					previewSource.value = { slug, md };
					ast.value = result;
				}
			} catch (error) {
				if (stale) return;
				ast.value = undefined;
				previewError.value = true;
				console.error("Failed to parse Markdown preview", error);
			}
		},
		{ immediate: true },
	);
});

// const editor = ref<Monaco.editor.ICodeEditor | null>(null);

// const getSelection = () => {
// 	if (editor.value) {
// 		const model = editor.value.getModel();
// 		const selection = editor.value.getSelection();

// 		if (model && selection) {
// 			const start = model.getOffsetAt(selection.getStartPosition());
// 			const end = model.getOffsetAt(selection.getEndPosition());
// 			return { start, end };
// 		}
// 	}
// 	return { start: 0, end: 0 };
// };

// const initialSetupEditor = (editorPassed: Monaco.editor.ICodeEditor) => {
// 	editor.value = editorPassed;
// };

// const monaco = useMonaco();
// onMounted(() => {
// 	setTimeout(() => {
// 		if (monaco && import.meta.client) {
// 			const { editor } = monaco;
// 			const editors = editor.getEditors();
// 			editors.map(initialSetupEditor);
// 		}
// 	}, 100);
// });

// const wrapSelection = (wrapper: string) => {
//     const { start, end } = getSelection();
//     const wrapperLength = wrapper.length;
//     const checkString = state.md;
//     if (editor.value) {
//         if (
//             checkString.slice(start - wrapperLength, start) === wrapper &&
//             checkString.slice(end, end + wrapperLength) === wrapper
//         ) {
//             console.log("Already wrapped");
//             // Unwrap if already wrapped
//             editor.value.pushEditOperations([
//                 {
//                     range: new Range(
//                         start - wrapperLength,
//                         start,
//                         end + wrapperLength,
//                         end
//                     ),
//                     text: checkString.slice(start, end),
//                 },
//             ]);
//         } else {
//             // Wrap
//             editor.value.pushEditOperations([
//                 {
//                     range: new Range(start, start),
//                     text: wrapper,
//                 },
//                 {
//                     range: new Range(end, end),
//                     text: wrapper,
//                 },
//             ]);
//         }
//     }
// };

// defineShortcuts({
//     meta_b: { handler: () => wrapSelection("**"), usingInput: true },
// });
</script>

<template>
	<div class="flex flex-col gap-4">
		<UAlert
			title="Редактор контента "
			:color="useKeyToColor('edit_content')"
			variant="soft"
			icon="line-md:document-code-twotone"
			:class="sectionActive ? 'cursor-zoom-out' : 'cursor-zoom-in'"
			@click="sectionActive = sectionActive ? '' : 'true'"
		/>
		<template v-if="sectionActive">
			<div>
				<UButtonGroup class="w-full">
					<UInputMenu
						v-model="selectedSlug"
						v-model:query="newPageSlug"
						class="w-full"
						:options="content"
						value-attribute="label"
						placeholder="URL страницы"
						name="content-slug"
					>
						<template #option-empty="{ query }">
							Страница с URL <q>{{ query }}</q> не существует, но
							вы можете создать её, нажав на +
						</template>
						<template #empty>
							Пока что не создано ни одной страницы
						</template>
					</UInputMenu>
					{{ newPageSlug }}
					<UTooltip
						v-show="newPageSlug !== selectedSlug"
						text="Создать страницу с вписанным в строку адресом"
					>
						<UButton
							color="gray"
							icon="line-md:plus"
							@click="createNewPage"
						/>
					</UTooltip>
					<UTooltip
						v-show="selectedPage"
						text="Переити к редактируемой странице"
					>
						<UButton
							color="gray"
							icon="material-symbols:eye-tracking-outline-rounded"
							:to="selectedSlug"
							target="_blank"
						/>
					</UTooltip>
					<UTooltip text="Сохранить страницу">
						<UButton
							color="gray"
							icon="akar-icons:save"
							:disabled="!selectedPage || draft === (fetchedMD ?? '')"
							@click="savePage"
						/>
					</UTooltip>
					<UTooltip text="Удалить страницу">
						<UButton
							color="red"
							icon="material-symbols:delete-outline"
							:disabled="!selectedPage"
							@click="promptDelete"
						/>
					</UTooltip>
				</UButtonGroup>
			</div>
			<div v-if="selectedPage" class="flex flex-wrap">
				<div
					class="flex max-h-screen min-h-96 w-full flex-col overflow-hidden xl:!w-1/2 xl:flex-1"
				>
					<div class="flex gap-1 px-2 pb-2" role="group" aria-label="Режим редактирования">
						<UButton :variant="editorMode === 'markdown' ? 'soft' : 'ghost'" :aria-pressed="editorMode === 'markdown'" @click="editorMode = 'markdown'">Markdown</UButton>
						<UButton :variant="editorMode === 'visual' ? 'soft' : 'ghost'" :aria-pressed="editorMode === 'visual'" @click="editorMode = 'visual'">Визуальный</UButton>
					</div>
					<ClientOnly>
						<Suspense>
							<LazyManageVisualEditor
								v-if="editorMode === 'visual'"
								:key="selectedSlug"
								v-model="draft"
								:slug="selectedSlug"
								:pages="content ?? []"
								:can-upload="canUploadAttachments ?? false"
								@markdown="editorMode = 'markdown'"
								@hover="hoveredRange = $event"
							/>
							<LazyMonacoEditor
								v-else
								v-model="draft"
								lang="markdown"
								class="h-full flex-grow"
								:options="{
									theme:
										colorMode.value === 'dark' ? 'vs-dark' : 'vs',
								}"
							/>
						</Suspense>
					</ClientOnly>
				</div>
				<MarkdownFormatter
					ref="previewFormatter"
					class="max-h-screen w-full overflow-auto border border-gray-200 px-4 xl:w-1/2 dark:border-gray-800"
				>
					<UAlert
						v-if="previewError"
						title="Не удалось отобразить предпросмотр"
						color="red"
					/>
					<Suspense v-else @resolve="highlightPreview">
						<MDCRenderer v-if="ast" :body="ast.body" :data="ast.data" />
					</Suspense>
				</MarkdownFormatter>
			</div>
		</template>
	</div>
</template>

<style scoped>
:deep(.manage-preview-highlight) {
	@apply rounded bg-sky-100/80 dark:bg-sky-900/40;
}
</style>
