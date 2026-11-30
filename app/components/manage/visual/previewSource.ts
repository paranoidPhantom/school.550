import type { Plugin } from "unified";

export type PreviewRange = { start: number; end: number };

type PreviewNode = {
	type: string;
	properties?: Record<string, unknown>;
	position?: { start: { offset?: number } };
};

// MDC parses the body after stripping frontmatter. Translate offsets back to the full draft.
export const markPreviewSource: Plugin<
	[number],
	{ type: "root"; children: PreviewNode[] }
> = (sourceLength) => (tree, file) => {
	const bodyOffset = sourceLength - String(file.value).length;
	for (const node of tree.children) {
		const start = node.position?.start.offset;
		if (node.type === "element" && start != null) {
			node.properties ??= {};
			node.properties["data-manage-preview-offset"] = bodyOffset + start;
		}
	}
};
