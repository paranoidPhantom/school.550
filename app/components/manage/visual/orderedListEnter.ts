import { Extension } from "@tiptap/core";

// Typing the space normally triggers StarterKit's input rule. A pasted line or
// a marker inserted with the rest of the text can bypass that rule.
export const orderedListEnter = Extension.create({
	name: "visualOrderedListEnter",
	priority: 110,
	addKeyboardShortcuts() {
		return {
			Enter: () => {
				const { state, view } = this.editor;
				const { empty, $from } = state.selection;
				if (
					view.composing ||
					!empty ||
					$from.depth !== 1 ||
					$from.parent.type.name !== "paragraph" ||
					$from.parentOffset !== $from.parent.content.size
				)
					return false;
				const match = /^ {0,3}(\d{1,9})[.)][ \t\u00a0]+(?=\S)/.exec(
					$from.parent.textBetween(
						0,
						$from.parentOffset,
						"\n",
						"\ufffc",
					),
				);
				if (!match) return false;
				return this.editor
					.chain()
					.deleteRange({
						from: $from.start(),
						to: $from.start() + match[0].length,
					})
					.toggleList("orderedList", "listItem", false, {
						start: Number(match[1]),
					})
					.splitListItem("listItem")
					.run();
			},
		};
	},
});
