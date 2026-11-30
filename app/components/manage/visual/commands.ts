import type { BlockKind } from "./source";

export type BlockCommand = {
	label: string;
	keywords: string;
	kind: BlockKind;
	raw: string;
	inline?:
		| "text"
		| "h1"
		| "h2"
		| "bullet"
		| "ordered"
		| "quote"
		| "table"
		| "divider";
	asset?: "image";
};

export const blockCommands: BlockCommand[] = [
	{
		label: "Текст",
		keywords: "text paragraph абзац",
		kind: "text",
		raw: "",
		inline: "text",
	},
	{
		label: "Заголовок 1",
		keywords: "heading h1",
		kind: "text",
		raw: "# Заголовок",
		inline: "h1",
	},
	{
		label: "Заголовок 2",
		keywords: "heading h2",
		kind: "text",
		raw: "## Заголовок",
		inline: "h2",
	},
	{
		label: "Маркированный список",
		keywords: "list bullet",
		kind: "text",
		raw: "- Пункт списка",
		inline: "bullet",
	},
	{
		label: "Нумерованный список",
		keywords: "list ordered",
		kind: "text",
		raw: "1. Пункт списка",
		inline: "ordered",
	},
	{
		label: "Цитата",
		keywords: "quote",
		kind: "text",
		raw: "> Цитата",
		inline: "quote",
	},
	{
		label: "Таблица",
		keywords: "table строки столбцы",
		kind: "text",
		raw: "| Столбец 1 | Столбец 2 |\n| --- | --- |\n|  |  |",
		inline: "table",
	},
	{
		label: "Разделитель",
		keywords: "--- divider rule горизонтальная линия",
		kind: "divider",
		raw: "---",
		inline: "divider",
	},
	{
		label: "Изображение",
		keywords: "image фото",
		kind: "text",
		raw: "",
		asset: "image",
	},
	{
		label: "Документ",
		keywords: "Document pdf файл",
		kind: "document",
		raw: '::Document\n---\nresource: ""\n---\n::',
	},
	{
		label: "Карточки новостей",
		keywords: "ArticleList новости",
		kind: "article-list",
		raw: "::ArticleList\n---\narticles: []\n---\n::",
	},
	{
		label: "Карусель изображений",
		keywords: "ImageCarousel фото",
		kind: "image-carousel",
		raw: "::ImageCarousel\n---\nimages: []\n---\n::",
	},
	{
		label: "Папка документов",
		keywords: "Docs директория",
		kind: "docs",
		raw: ":docs{base='/documents'}",
	},
];

const normalize = (text: string) =>
	text.toLocaleLowerCase("ru").replaceAll("ё", "е");

export function searchCommands(value: string) {
	const query = normalize(value.replace(/^\//, "").trim());
	if (!query) return blockCommands;
	function rank(item: BlockCommand) {
		const label = normalize(item.label);
		if (label === query) return 0;
		if (label.startsWith(query)) return 1;
		const keywords = normalize(item.keywords);
		if (label.includes(query)) return 2;
		if (keywords.includes(query)) return 3;
		if (query.length < 2) return Infinity;
		let best = Infinity;
		for (const word of `${label} ${keywords}`.split(/\s+/)) {
			let start = -1;
			let end = -1;
			for (const char of query) {
				end = word.indexOf(char, end + 1);
				if (end < 0) break;
				if (start < 0) start = end;
			}
			if (end >= 0)
				best = Math.min(
					best,
					4 + (end - start + 1 - query.length) + start,
				);
		}
		return best;
	}
	return blockCommands
		.map((item) => ({ item, score: rank(item) }))
		.filter(({ score }) => Number.isFinite(score))
		.sort((a, b) => a.score - b.score)
		.map(({ item }) => item);
}
