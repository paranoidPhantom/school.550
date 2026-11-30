import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMdc from "remark-mdc";
import { isMap, isScalar, isSeq, parseDocument } from "yaml";
import { readHtmlBlock } from "./htmlSource";

export type BlockKind =
	| "text"
	| "divider"
	| "document"
	| "article-list"
	| "image-carousel"
	| "docs"
	| "html-image"
	| "html-link"
	| "raw";
export type SourceBlock = {
	kind: BlockKind;
	raw: string;
	before: string;
	fixed?: boolean;
	hidden?: boolean;
};
type Node = {
	type: string;
	spread?: boolean;
	name?: string;
	attributes?: Record<string, unknown>;
	checked?: boolean | null;
	identifier?: string;
	url?: string;
	title?: string | null;
	children?: Node[];
	position?: { start: { offset?: number }; end: { offset?: number } };
};

const parser = unified()
	.use(remarkParse)
	.use(remarkFrontmatter)
	.use(remarkGfm)
	.use(remarkMdc);
const richTypes = new Set([
	"paragraph",
	"heading",
	"text",
	"strong",
	"emphasis",
	"delete",
	"link",
	"inlineCode",
	"blockquote",
	"list",
	"listItem",
	"code",
	"thematicBreak",
	"break",
	"image",
	"table",
	"tableRow",
	"tableCell",
]);
const isRich = (node: Node): boolean =>
	richTypes.has(node.type) &&
	node.checked == null &&
	(node.children ?? []).every(isRich);

function blockKind(node: Node, raw: string): BlockKind {
	if (node.type === "thematicBreak") return "divider";
	if (
		node.type === "html" ||
		(node.type === "paragraph" && node.children?.[0]?.type === "html")
	) {
		const html = readHtmlBlock(raw);
		if (html) return html.tag === "img" ? "html-image" : "html-link";
	}
	const child =
		node.type === "paragraph" && node.children?.length === 1
			? node.children[0]!
			: node;
	if (
		child.type === "textComponent" &&
		child.name === "docs" &&
		readFolder(raw) !== undefined
	)
		return "docs";
	if (node.type === "containerComponent" && readContainer(raw)) {
		if (node.name === "document") return "document";
		if (node.name === "article-list") return "article-list";
		if (node.name === "image-carousel") return "image-carousel";
	}
	return isRich(node) ? "text" : "raw";
}

export function splitSource(source: string): {
	blocks: SourceBlock[];
	tail: string;
} {
	const root = parser.parse(source) as Node;
	let end = 0;
	const blocks = (root.children ?? []).map((node): SourceBlock => {
		const start = node.position?.start.offset;
		const stop = node.position?.end.offset;
		if (start == null || stop == null || start < end)
			throw new Error("Invalid source offsets");
		const raw = source.slice(start, stop);
		const block = {
			before: source.slice(end, start),
			raw,
			kind: blockKind(node, raw),
			fixed: node.type === "yaml",
			hidden:
				node.type === "definition" &&
				node.identifier === "comment" &&
				node.url === "" &&
				typeof node.title === "string" &&
				/^\[comment\]:[ \t]*<>[ \t]+\(/i.test(raw),
		};
		end = stop;
		return block;
	});
	return { blocks, tail: source.slice(end) };
}

export function joinSource(blocks: SourceBlock[], tail: string) {
	return blocks.map((block) => block.before + block.raw).join("") + tail;
}

export const isSafeDocumentLabel = (value: string) =>
	!/^[ \t]*(?::{2,}|#[ \t]*\w)/m.test(value);

export function readContainer(raw: string) {
	// Edit only simple, fenced prop maps. Preserve the opener, slot source and closing fence.
	const match =
		/^(::[\w-]+[ \t]*\r?\n---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*\r?\n)([\s\S]*?)(^::[ \t]*)(?![\s\S])/m.exec(
			raw,
		);
	if (!match) return;
	const [, head, yaml, separator, slot, close] = match as unknown as [
		string,
		string,
		string,
		string,
		string,
		string,
	];
	const doc = parseDocument(yaml);
	if (doc.errors.length || !isMap(doc.contents)) return;
	const eol = head.includes("\r\n") ? "\r\n" : "\n";
	return {
		doc,
		slot,
		writeScalar(path: (string | number)[], value: string) {
			const node = doc.getIn(path, true);
			if (
				isScalar(node) &&
				node.range &&
				!node.anchor &&
				!node.tag &&
				!/[\r\n]/.test(yaml.slice(node.range[0], node.range[1]))
			) {
				return (
					head +
					yaml.slice(0, node.range[0]) +
					JSON.stringify(value) +
					yaml.slice(node.range[1]) +
					separator +
					slot +
					close
				);
			}
			doc.setIn(path, value);
			return this.write();
		},
		write(changedSlot = slot) {
			return (
				head +
				doc.toString({ lineWidth: 0 }).replaceAll("\n", eol) +
				separator +
				changedSlot +
				close
			);
		},
		writeLabel(value: string) {
			if (!isSafeDocumentLabel(value)) return raw;
			// Keep YAML byte-for-byte when only the default slot changes.
			return (
				head +
				yaml +
				separator +
				(value ? value.replace(/\r?\n/g, eol) + eol : "") +
				close
			);
		},
	};
}

const inlineFolder = /^(:docs\{\s*base\s*=\s*)(['"])(.*?)\2(\s*\})$/i;
export function readFolder(raw: string) {
	return inlineFolder.exec(raw)?.[3];
}

export function writeFolder(raw: string, path: string) {
	const match = inlineFolder.exec(raw);
	if (!match || /[\r\n<>]/.test(path)) return raw;
	const quote = path.includes(match[2]!)
		? match[2] === '"'
			? "'"
			: '"'
		: match[2]!;
	if (path.includes(quote)) return raw;
	return match[1] + quote + path + quote + match[4];
}

export function listYaml(raw: string, key: string): unknown[] | undefined {
	const source = readContainer(raw);
	try {
		return source && isSeq(source.doc.get(key, true))
			? source.doc.toJSON()[key]
			: undefined;
	} catch {
		return undefined;
	}
}

export function pageMetadata(md: string) {
	try {
		const match =
			/^(?:\uFEFF)?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(
				md,
			);
		if (!match || match.index !== 0) return {};
		const doc = parseDocument(match[1]!);
		const data = doc.get("title"),
			desc = doc.get("description");
		return {
			title: typeof data === "string" ? data : undefined,
			description: typeof desc === "string" ? desc : undefined,
		};
	} catch {
		return {};
	}
}

export type PageMetaKey = "title" | "description";

export function writePageMetadata(
	raw: string,
	key: PageMetaKey,
	value: string,
) {
	const match = /^(---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*)$/m.exec(raw);
	if (!match || match[0] !== raw) return;
	const [, head, yaml, close] = match;
	const doc = parseDocument(yaml!);
	if (doc.errors.length || (doc.contents && !isMap(doc.contents))) return;
	const node = doc.get(key, true);
	if (
		node !== undefined &&
		(!isScalar(node) ||
			typeof node.value !== "string" ||
			node.anchor ||
			node.tag)
	)
		return;
	if (
		isScalar(node) &&
		node.range &&
		!/[\r\n]/.test(yaml!.slice(...node.range.slice(0, 2)))
	) {
		return (
			head +
			yaml!.slice(0, node.range[0]) +
			JSON.stringify(value) +
			yaml!.slice(node.range[1]) +
			close
		);
	}
	const eol = head!.includes("\r\n") ? "\r\n" : "\n";
	if (!node && !doc.has(key))
		return head + yaml! + `${key}: ${JSON.stringify(value)}${eol}` + close;
	doc.set(key, value);
	return head + doc.toString({ lineWidth: 0 }).replaceAll("\n", eol) + close;
}

export function sameMarkdown(left: string, right: string) {
	function normalizeTextSpacing(
		node: Node & { value?: string },
		inCell = false,
	) {
		inCell ||= node.type === "tableCell";
		// The visual editor doesn't distinguish tight and loose list spacing.
		if (node.type === "list" || node.type === "listItem") delete node.spread;
		// Table text uses HTML whitespace collapsing. Keep code and attributes exact.
		if (node.type === "text" && typeof node.value === "string") {
			// A soft newline is rendered as a space; hard breaks are separate nodes.
			node.value = node.value.replace(/[ \t]*\r?\n[ \t]*/g, " ");
			if (inCell) node.value = node.value.replace(/[ \t]+/g, " ");
		}
		node.children?.forEach((child) => normalizeTextSpacing(child, inCell));
	}
	const semantic = (source: string) => {
		const tree = parser.parse(source);
		normalizeTextSpacing(tree);
		return JSON.stringify(tree, (key, value) =>
			key === "position" ? undefined : value,
		);
	};
	return semantic(left) === semantic(right);
}
