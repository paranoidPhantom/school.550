import { flattenExtensions, type JSONContent } from "@tiptap/core";
import { Image } from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { Markdown, MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { sameMarkdown, splitSource, type SourceBlock } from "./source";

const contentExtensions = [
	StarterKit.configure({ link: { openOnClick: false } }),
	Image.configure({ inline: true }),
	TableKit.configure({ table: { renderWrapper: true } }),
];
const markedOptions = { gfm: true };
export const richExtensions = [
	...contentExtensions,
	Markdown.configure({ markedOptions }),
];
const markdown = new MarkdownManager({
	extensions: flattenExtensions(contentExtensions),
	markedOptions,
});

export function parseRichMarkdown(source: string) {
	const document = markdown.parse(source);
	function unwrap(node: JSONContent) {
		if (node.type === "codeBlock") return;
		// Tiptap's Markdown parser can return a list item without its required paragraph.
		if (node.type === "listItem" && !node.content?.length)
			node.content = [{ type: "paragraph" }];
		if (
			node.type === "text" &&
			node.text &&
			!node.marks?.some((mark) => mark.type === "code")
		)
			node.text = node.text.replace(/[ \t]*\r?\n[ \t]*/g, " ");
		node.content?.forEach(unwrap);
	}
	unwrap(document);
	return document;
}

export function groupRichBlocks(blocks: SourceBlock[]) {
	const canEdit = (raw: string) =>
		sameMarkdown(raw, markdown.serialize(parseRichMarkdown(raw)));
	const groups: SourceBlock[] = [];
	for (const block of blocks) {
		const prev = groups.at(-1);
		let current = { ...block };
		if (current.kind === "text" && !canEdit(current.raw)) {
			current = { ...current, kind: "raw" };
		}
		// The serializer can merge adjacent lists whose original markers differ.
		if (
			current.kind === "text" &&
			prev?.kind === "text" &&
			(!/^[ \t]{0,3}(?:\d{1,9}[.)]|[-+*])[ \t]/.test(current.raw) ||
				canEdit(prev.raw + current.before + current.raw))
		)
			prev.raw += current.before + current.raw;
		else groups.push(current);
	}
	return groups;
}

export function preserveRichSource(original: string, edited: JSONContent) {
	const output = markdown.serialize(edited);
	if (!output.trim()) return "";
	const parsed = parseRichMarkdown(original).content ?? [];
	const next = edited.content ?? [];
	const { blocks, tail } = splitSource(original);
	if (blocks.length !== parsed.length) return output;
	const equal = (left: JSONContent, right: JSONContent) =>
		markdown.serialize({ type: "doc", content: [left] }) ===
		markdown.serialize({ type: "doc", content: [right] });
	let start = 0;
	let end = 0;
	while (
		start < Math.min(parsed.length, next.length) &&
		equal(parsed[start]!, next[start]!)
	)
		start++;
	while (
		end < Math.min(parsed.length, next.length) - start &&
		equal(parsed[parsed.length - 1 - end]!, next[next.length - 1 - end]!)
	)
		end++;
	if (start === parsed.length && start === next.length) return original;
	const eol = original.includes("\r\n") ? "\r\n" : "\n";
	const prefix = blocks
		.slice(0, start)
		.map((b) => b.before + b.raw)
		.join("");
	const middle = markdown
		.serialize({
			type: "doc",
			content: next.slice(start, next.length - end),
		})
		.replaceAll("\n", eol)
		.trimEnd();
	const suffixBlocks = end ? blocks.slice(-end) : [];
	const suffix = suffixBlocks
		.map((b, i) => (i ? b.before : "") + b.raw)
		.join("");
	const before = blocks[start]?.before;
	const after = suffixBlocks[0]?.before;
	const separator = (source?: string) =>
		source && /\n/.test(source) ? source : eol + eol;
	const result =
		prefix +
		(middle ? (prefix ? separator(before) : "") + middle : "") +
		(suffix ? (prefix || middle ? separator(after) : "") + suffix : "") +
		tail;
	return sameMarkdown(result, output) ? result : output.replaceAll("\n", eol);
}
