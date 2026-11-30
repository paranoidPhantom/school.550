import { expect, test } from "bun:test";
import { parseMarkdown } from "@nuxtjs/mdc/runtime";
import { markPreviewSource } from "../app/components/manage/visual/previewSource";
import { searchCommands } from "../app/components/manage/visual/commands";
import { readHtmlBlock } from "../app/components/manage/visual/htmlSource";
import {
	groupRichBlocks,
	parseRichMarkdown,
	preserveRichSource,
} from "../app/components/manage/visual/richMarkdown";
import {
	writePageMetadata,
	joinSource,
	isSafeDocumentLabel,
	listYaml,
	pageMetadata,
	readContainer,
	readFolder,
	sameMarkdown,
	splitSource,
	writeFolder,
} from "../app/components/manage/visual/source";
import {
	availableName,
	encodedPath,
	filePath,
	localAssetPath,
} from "../app/components/manage/visual/assets";

test("HTML attributes decode once and retain their meaning when written", () => {
	const block = readHtmlBlock(
		'<img src="/image.png" alt="&copy; &amp;copy; &quot;">',
	)!;
	const alt = block.get("alt")!;
	expect(alt).toBe('© &copy; "');
	expect(block.write("alt", alt)).toBe(
		'<img src="/image.png" alt="© &amp;copy; &quot;">',
	);
	expect(readHtmlBlock(block.write("alt", alt))?.get("alt")).toBe(alt);
});

test("document captions reject named slots and fences before changing source", () => {
	const raw = "::Document\n---\nresource: file.pdf\n---\nПодпись\n::";
	const block = readContainer(raw)!;
	for (const caption of ["Подпись\n#default\nСлот", "  ::Document"]) {
		expect(isSafeDocumentLabel(caption)).toBe(false);
		expect(block.writeLabel(caption)).toBe(raw);
	}
	expect(block.writeLabel("Новая подпись")).toBe(
		raw.replace("Подпись", "Новая подпись"),
	);
});

test("loose numbered lists stay editable with their starting number and nested bullets", () => {
	const source =
		"Порядок:\r\n\r\n3) Три\r\n\r\n4) Четыре\r\n   - Подпункт\r\n\r\n_Подпись_";
	const { blocks, tail } = splitSource(source);
	const grouped = groupRichBlocks(blocks);
	expect(grouped.map(({ kind }) => kind)).toEqual(["text"]);
	expect(joinSource(grouped, tail)).toBe(source);
	const edited = parseRichMarkdown(source.replace("Четыре", "Четыре!"));
	expect(edited.content?.[1]?.attrs?.start).toBe(3);
	expect(edited.content?.[1]?.content?.[1]?.content?.[1]?.type).toBe(
		"bulletList",
	);
	const saved = preserveRichSource(source, edited);
	expect(sameMarkdown(saved, source.replace("Четыре", "Четыре!"))).toBe(true);
	expect(saved).toStartWith("Порядок:\r\n\r\n");
	expect(saved).toEndWith("\r\n\r\n_Подпись_");
});

test("adjacent numbered lists with different markers stay separate", () => {
	const source = "1. Первый список\n\n1) Второй список";
	const { blocks, tail } = splitSource(source);
	const grouped = groupRichBlocks(blocks);
	expect(grouped.map(({ kind }) => kind)).toEqual(["text", "text"]);
	expect(joinSource(grouped, tail)).toBe(source);
});

test("an empty numbered item can be serialized while the user is typing", () => {
	const source = "1. Первый пункт\n2. ";
	const parsed = parseRichMarkdown(source);
	expect(parsed.content?.[0]?.content?.[1]?.content?.[0]?.type).toBe(
		"paragraph",
	);
	expect(preserveRichSource(source, parsed)).toBe(source);
	expect(
		preserveRichSource(source, parseRichMarkdown(`${source}Второй пункт`)),
	).toBe(`${source}Второй пункт`);
});

test("a legacy HTML image directly after a list is not swallowed by the last item", async () => {
	const intro =
		"Порядок приема в группы дополнительного образования на 2026-2027 учебный год:";
	const list =
		"- набор в группы дополнительного образования на 2026-2027 год ведется до 10 сентября 2026 года.\n- необходимо заполнить заявление на прием";
	const image =
		'<img src = "https://db.portal.ort.spb.ru/_fs/documents/ОДОД/как записаться.png" width = 80%> ';
	for (const eol of ["\n", "\r\n"]) {
		const source = [intro, list, image].join("\n").replaceAll("\n", eol);
		const { blocks, tail } = splitSource(source);
		const grouped = groupRichBlocks(blocks);
		expect(grouped.map(({ kind }) => kind)).toEqual(["text", "html-image"]);
		expect(joinSource(grouped, tail)).toBe(source);
		const edited = parseRichMarkdown(
			grouped[0]!.raw.replace("заявление на прием", "заявление на приём"),
		);
		grouped[0]!.raw = preserveRichSource(grouped[0]!.raw, edited);
		expect(joinSource(grouped, tail)).toBe(
			source.replace("заявление на прием", "заявление на приём"),
		);
		const { body } = await parseMarkdown(source);
		expect(
			body.children.flatMap((node) =>
				node.type === "element" ? [node.tag] : [],
			),
		).toEqual(["p", "ul", "img"]);
	}
});

const news = `---
title: Новости
description: Новости школы
---
[comment]: <> (Новые карточки добавлять в начало)

::ArticleList
---
articles:
    - title: "Первая карточка" # сохранить
      to: "/news/first"
      image: "https://example.test/_fs/Картинка 1.png"
      customHeight: "350px"
    - title: "Вторая карточка"
      to: "/news/second"
---
::
`;

test("soft-wrapped Russian prose stays editable next to a Document without rewriting the draft", () => {
	const intro =
		"Запись детей на краткосрочные образовательные программы по сертификатам персонифицированного \nфинансирования дополнительного образования >> ";
	const document =
		"::Document\n---\nresource: documents/ОДОД/сертификат.pdf\n---\nЗапись по сертификатам: подробнее\n:: ";
	const prose =
		"Структурное подразделение **Отделение дополнительного образования детей** существует в \nГБОУ СОШ № 550 с первого сентября 2025 года. \nВ настоящий момент в ОДОД открыто 37 групп.";
	const source = `${intro}\n${document}\n\n${prose}`;
	const { blocks, tail } = splitSource(source);
	const grouped = groupRichBlocks(blocks);
	expect(grouped.map(({ kind }) => kind)).toEqual([
		"text",
		"document",
		"text",
	]);
	expect(joinSource(grouped, tail)).toBe(source);
	const edited = parseRichMarkdown(prose);
	expect(edited.content?.[0]?.content?.[2]?.text).toContain(
		"существует в ГБОУ СОШ № 550",
	);
	expect(preserveRichSource(prose, edited)).toBe(prose);
	expect(
		preserveRichSource(
			`${prose}\n\nСтарый текст`,
			parseRichMarkdown(`${prose}\n\nНовый текст`),
		),
	).toBe(`${prose}\n\nНовый текст`);
});

test("soft-wrap handling keeps explicit line breaks and code intact", () => {
	const source = "Первая строка  \nВторая строка\n\n```txt\na\nb\n```";
	const parsed = parseRichMarkdown(source);
	expect(parsed.content?.[0]?.content?.[1]?.type).toBe("hardBreak");
	expect(parsed.content?.[1]?.content?.[0]?.text).toBe("a\nb");
	expect(preserveRichSource(source, parsed)).toBe(source);
});

test("standalone HTML images and anchors preserve source and edit individual attributes", () => {
	const image =
		'<img src = "https://db.portal.ort.spb.ru/_fs/documents/ОДОД/как записаться.png" width = 80%>';
	const link = '<a ahref="https://dopobr.petersburgedu.ru/">';
	const source = `${image}\n\n${link}`;
	const { blocks, tail } = splitSource(source);
	expect(blocks.map(({ kind }) => kind)).toEqual(["html-image", "html-link"]);
	expect(joinSource(groupRichBlocks(blocks), tail)).toBe(source);
	expect(readHtmlBlock(image)?.get("width")).toBe("80%");
	expect(readHtmlBlock(image)?.write("width", "90%")).toBe(
		image.replace("width = 80%", 'width="90%"'),
	);
	expect(
		readHtmlBlock(link)?.write(
			"href",
			"https://dopobr.petersburgedu.ru/",
			"ahref",
		),
	).toBe(link.replace("ahref", "href"));
	const labeled = `<a class='example' ahref='https://example.org/?a=1&amp;b=2' target='_blank'>Подробнее</a>`;
	const anchor = readHtmlBlock(labeled)!;
	expect(anchor.label).toBe("Подробнее");
	expect(anchor.write("href", anchor.get("ahref")!, "ahref")).toBe(
		`<a class='example' href="https://example.org/?a=1&amp;b=2" target='_blank'>Подробнее</a>`,
	);
	expect(readHtmlBlock(`${image} <script>alert(1)</script>`)).toBeUndefined();
});

test("preview elements map back to draft offsets after metadata and hidden notes", async () => {
	const md = [
		"---",
		"title: Проверка",
		"---",
		"",
		"[comment]: <> (Заметка)",
		"",
		"## Раздел",
		"",
		"Повтор",
		"",
		"Повтор",
		"",
		"::Document",
		"---",
		"resource: a.pdf",
		"---",
		"Документ",
		"::",
	].join("\r\n");
	const result = await parseMarkdown(md, {
		configs: [
			{
				unified: {
					post: (processor) =>
						processor.use(markPreviewSource, md.length),
				},
			},
		],
	});
	const nodes = result.body.children.filter(
		(node) => node.type === "element",
	);
	expect(
		nodes.map((node) => [
			node.tag,
			node.props?.["data-manage-preview-offset"],
		]),
	).toEqual([
		["h2", md.indexOf("## Раздел")],
		["p", md.indexOf("Повтор")],
		["p", md.lastIndexOf("Повтор")],
		["document", md.indexOf("::Document")],
	]);
});

test("tables with extra spaces inside cells stay editable without rewriting the source on open", () => {
	const source = `| Платная дополнительная общеобразовательная  общеразвивающая программа | Количество  вакантных мест |
|:-------------|:-------------:|
| Подготовительный курс для будущих первоклассников «**Окружающий мир**» | 25 |
| Подготовительный курс для будущих пятиклассников «**Наши возможности**»  |  25 |
| Подготовительный курс для будущих пятиклассников «**Веселая математика**» |  25 |
| Подготовительный курс для будущих пятиклассников  «**Знай и люби русский язык**» |  25 |
|"**Образ и мысль**" 1 класс  | 0 |
| «**Город мастеров**» 1 класс  | 0  |
| «**Компьютерный дизайн**» 4-6 класс  |  6 |
|  «**Веселые кисточки**» 1-4 класс |  6 |`;
	const { blocks, tail } = splitSource(source);
	const grouped = groupRichBlocks(blocks);
	expect(grouped.map((block) => block.kind)).toEqual(["text"]);
	expect(joinSource(grouped, tail)).toBe(source);
	expect(sameMarkdown("A  B", "A B")).toBe(false);
	expect(sameMarkdown("| `A  B` |\n| --- |", "| `A B` |\n| --- |")).toBe(
		false,
	);
});
const teachers = `---
title: Педагогический состав
---

## Педагогический состав школы

---
::Document
---
resource: documents/Основные/Педсостав_НОО.pdf
icon: file
---
Персональный состав педагогических работников НОО
::
---
:docs{base='/documents/Графики'} 

::ImageCarousel
---
images:
  - /one.png
  - /two.png
---
::

::CustomBlock
Сохранить этот блок
::
`;

test("editor notes are hidden in Visual but survive neighboring edits verbatim", () => {
	const note = "[comment]: <> (Оптимальный размер картинки 375х500)";
	const source = `${note}\r\n\r\n## Новости\r\n\r\n[school]: </about> (Сайт школы)\r\n`;
	const { blocks, tail } = splitSource(source);
	const grouped = groupRichBlocks(blocks);
	expect(
		grouped.filter((block) => block.hidden).map((block) => block.raw),
	).toEqual([note]);
	expect(joinSource(grouped, tail)).toBe(source);
	grouped.find((block) => block.kind === "text")!.raw = "## Обновления";
	expect(joinSource(grouped, tail)).toBe(
		source.replace("Новости", "Обновления"),
	);
});

test("neighboring headings, paragraphs and images share an editor without crossing MDC", () => {
	const input =
		"## Заголовок\n\nТекст с **выделением**\n\n![Фото](/photo.png)\n\n" +
		teachers;
	const { blocks, tail } = splitSource(input);
	const grouped = groupRichBlocks(blocks);
	expect(grouped[0]?.raw).toStartWith(
		"## Заголовок\n\nТекст с **выделением**\n\n![Фото](/photo.png)",
	);
	expect(joinSource(grouped, tail)).toBe(input);
});

test("editing one paragraph leaves the original heading style and spacing intact", () => {
	const input = "Заголовок\n=========\n\n\nТекст";
	const document = {
		type: "doc",
		content: [
			{
				type: "heading",
				attrs: { level: 1 },
				content: [{ type: "text", text: "Заголовок" }],
			},
			{
				type: "paragraph",
				content: [{ type: "text", text: "Новый текст" }],
			},
		],
	};
	expect(preserveRichSource(input, document)).toBe(
		input.replace("Текст", "Новый текст"),
	);
});

test("editing page metadata preserves comments and unrelated keys", () => {
	const input = "---\r\ntitle: Старое # комментарий\r\nlayout: school\r\n---";
	expect(writePageMetadata(input, "title", "Новое")).toBe(
		input.replace("Старое", '"Новое"'),
	);
	expect(writePageMetadata(input, "description", "Текст")).toBe(
		input.replace(/---$/, 'description: "Текст"\r\n---'),
	);
});

test("opening Visual mode preserves Markdown, frontmatter, comments and inline MDC", () => {
	for (const source of [
		news,
		teachers,
		teachers.replaceAll("\n", "\r\n"),
		"",
		"  \n",
	]) {
		const { blocks, tail } = splitSource(source);
		expect(joinSource(blocks, tail)).toBe(source);
	}
	expect(splitSource(teachers).blocks.map((block) => block.kind)).toEqual([
		"raw",
		"text",
		"divider",
		"document",
		"divider",
		"docs",
		"image-carousel",
		"raw",
	]);
	expect(pageMetadata(news)).toEqual({
		title: "Новости",
		description: "Новости школы",
	});
});

test("triple-dash dividers remain separate blocks without changing frontmatter or Setext headings", () => {
	const source =
		"---\r\ntitle: Страница\r\n---\r\n\r\nЗаголовок\r\n---\r\n\r\n---\r\n\r\nТекст\r\n";
	const { blocks, tail } = splitSource(source);
	const grouped = groupRichBlocks(blocks);
	expect(grouped.map((block) => block.kind)).toEqual([
		"raw",
		"text",
		"divider",
		"text",
	]);
	expect(grouped[0]?.fixed).toBe(true);
	expect(grouped[2]?.raw).toBe("---");
	expect(joinSource(grouped, tail)).toBe(source);
});

test("GFM tables with formatting, escaped pipes and alignment open as editable content", () => {
	const source =
		"## Таблица\n\n| Имя | Ссылка |\n| :--- | ---: |\n| **А\\|Б** | [Новости](/news) |\n\nТекст";
	const { blocks, tail } = splitSource(source);
	const grouped = groupRichBlocks(blocks);
	expect(grouped.map((block) => block.kind)).toEqual(["text"]);
	expect(joinSource(grouped, tail)).toBe(source);
});

test("editing a table cell preserves adjacent Markdown and keeps GFM alignment", () => {
	const source =
		"Заголовок\n=========\n\n| Имя | Число |\n| :--- | ---: |\n| Старое | 10 |\n\n_Подпись_";
	const cell = (type: string, text: string, align: string) => ({
		type,
		attrs: { align },
		content: [{ type: "paragraph", content: [{ type: "text", text }] }],
	});
	const edited = preserveRichSource(source, {
		type: "doc",
		content: [
			{
				type: "heading",
				attrs: { level: 1 },
				content: [{ type: "text", text: "Заголовок" }],
			},
			{
				type: "table",
				content: [
					{
						type: "tableRow",
						content: [
							cell("tableHeader", "Имя", "left"),
							cell("tableHeader", "Число", "right"),
						],
					},
					{
						type: "tableRow",
						content: [
							cell("tableCell", "Новое", "left"),
							cell("tableCell", "10", "right"),
						],
					},
				],
			},
			{
				type: "paragraph",
				content: [
					{
						type: "text",
						text: "Подпись",
						marks: [{ type: "italic" }],
					},
				],
			},
		],
	});
	expect(edited).toStartWith("Заголовок\n=========\n\n");
	expect(edited).toEndWith("\n\n_Подпись_");
	expect(sameMarkdown(edited, source.replace("Старое", "Новое"))).toBe(true);
});

test("editing a card preserves every other byte and scalar values remain strings", () => {
	const { blocks, tail } = splitSource(news);
	const list = blocks.find((block) => block.kind === "article-list")!;
	list.raw = readContainer(list.raw)!.writeScalar(
		["articles", 0, "title"],
		"2026",
	);
	expect(joinSource(blocks, tail)).toBe(
		news.replace('"Первая карточка"', '"2026"'),
	);
	expect(listYaml(list.raw, "articles")?.[0]).toMatchObject({
		title: "2026",
		customHeight: "350px",
	});
});

test("replacing a PDF preserves its label, other props and the rest of the page", () => {
	const { blocks, tail } = splitSource(teachers);
	const doc = blocks.find((block) => block.kind === "document")!;
	doc.raw = readContainer(doc.raw)!.writeScalar(
		["resource"],
		"documents/Основные/Новый файл.pdf",
	);
	expect(joinSource(blocks, tail)).toBe(
		teachers.replace(
			"documents/Основные/Педсостав_НОО.pdf",
			'"documents/Основные/Новый файл.pdf"',
		),
	);
	const folder = blocks.find((block) => block.kind === "docs")!;
	expect(readFolder(writeFolder(folder.raw, "/documents/Новое"))).toBe(
		"/documents/Новое",
	);
});

test("unsupported content is kept as source and rich-text guards detect lost syntax", () => {
	expect(splitSource("Текст с :custom{val='test'}").blocks[0]?.kind).toBe(
		"raw",
	);
	expect(sameMarkdown("### Текст", "### Текст\n")).toBe(true);
	expect(sameMarkdown("### Текст", "## Текст")).toBe(false);
});

test("attachment URLs encode Cyrillic and spaces without changing resource paths", () => {
	const base = "https://example.test/_fs";
	const path = "/documents/Новый файл.pdf";
	const url = base + encodedPath(path);
	expect(url).toContain("%20");
	expect(localAssetPath(url, base)).toBe(path);
	expect(
		localAssetPath("https://example.test/_fs-other/a.pdf", base),
	).toBeUndefined();
	for (const invalid of ["/docs/../file", "/docs/%2e%2e", "/docs\\file"])
		expect(() => filePath(invalid)).toThrow();
	expect(availableName("файл.pdf", new Set(["файл.pdf"]))).toBe(
		"файл (2).pdf",
	);
});
test("visual commands rank Russian prefixes, fuzzy matches and English aliases", () => {
	expect(
		searchCommands("/заг")
			.slice(0, 2)
			.map(({ label }) => label),
	).toEqual(["Заголовок 1", "Заголовок 2"]);
	expect(searchCommands("тбл")[0]?.label).toBe("Таблица");
	expect(searchCommands("pdf")[0]?.label).toBe("Документ");
	expect(searchCommands("папка док")[0]?.label).toBe("Папка документов");
	expect(searchCommands("xyzzy")).toEqual([]);
});
