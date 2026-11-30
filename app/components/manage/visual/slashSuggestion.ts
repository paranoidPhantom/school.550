import { Extension, type JSONContent } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, {
	exitSuggestion,
	type SuggestionProps,
} from "@tiptap/suggestion";
import { searchCommands, type BlockCommand } from "./commands";

const key = new PluginKey("visualSlash");
let nextMenuId = 0;

export function slashSuggestion(
	insert: (item: BlockCommand, right: string) => void,
	split: (content: JSONContent) => string,
) {
	return Extension.create({
		name: "visualSlash",
		priority: 200,
		addProseMirrorPlugins() {
			return [
				Suggestion<BlockCommand, BlockCommand>({
					editor: this.editor,
					pluginKey: key,
					char: "/",
					allowSpaces: true,
					startOfLine: true,
					allow: ({ state, range }) => {
						const pos = state.doc.resolve(range.from);
						return (
							pos.depth === 1 &&
							pos.parent.type.name === "paragraph" &&
							pos.parentOffset === 0 &&
							range.to === pos.end()
						);
					},
					items: ({ query }) => searchCommands(query),
					floatingUi: { strategy: "fixed" },
					command({ editor, range, props: item }) {
						const chain = editor.chain().focus().deleteRange(range);
						switch (item.inline) {
							case "text":
								chain.setParagraph().run();
								break;
							case "h1":
							case "h2":
								chain
									.setHeading({
										level: item.inline === "h1" ? 1 : 2,
									})
									.run();
								break;
							case "bullet":
								chain.toggleBulletList().run();
								break;
							case "ordered":
								chain.toggleOrderedList().run();
								break;
							case "quote":
								chain.toggleBlockquote().run();
								break;
							case "table":
								chain
									.insertTable({
										rows: 3,
										cols: 2,
										withHeaderRow: true,
									})
									.run();
								break;
							case "divider":
								chain.setHorizontalRule().run();
								break;
							default: {
								const end = editor.state.doc
									.resolve(range.from)
									.after(1);
								const right = split({
									type: "doc",
									content:
										editor.state.doc
											.slice(end)
											.content.toJSON() ?? [],
								});
								if (right) {
									// The parent owns the moved text now. Local undo must not duplicate it.
									chain
										.setMeta("addToHistory", false)
										.deleteRange({
											from: end - (range.to - range.from),
											to:
												editor.state.doc.content.size -
												(range.to - range.from),
										});
								}
								chain.run();
								insert(item, right);
							}
						}
					},
					render() {
						let popup: HTMLElement;
						let anchor: HTMLElement;
						let unmount: (() => void) | undefined;
						let current: SuggestionProps<
							BlockCommand,
							BlockCommand
						>;
						let index = 0;
						const id = `visual-slash-${++nextMenuId}`;
						function highlight() {
							const rows =
								popup.querySelectorAll<HTMLElement>(
									"[role=option]",
								);
							rows.forEach((row, i) =>
								row.setAttribute(
									"aria-selected",
									String(i === index),
								),
							);
							const active = rows[index];
							if (!active) {
								anchor.removeAttribute("aria-activedescendant");
								return;
							}
							anchor.setAttribute(
								"aria-activedescendant",
								active.id,
							);
							if (active.offsetTop < popup.scrollTop)
								popup.scrollTop = active.offsetTop;
							else if (
								active.offsetTop + active.offsetHeight >
								popup.scrollTop + popup.clientHeight
							)
								popup.scrollTop =
									active.offsetTop +
									active.offsetHeight -
									popup.clientHeight;
						}
						function renderItems(props: typeof current) {
							if (!current || current.query !== props.query)
								index = 0;
							current = {
								...props,
								items: props.loading
									? searchCommands(props.query)
									: props.items,
							};
							popup.replaceChildren();
							for (const [i, item] of current.items.entries()) {
								const row = document.createElement("button");
								row.id = `${id}-${i}`;
								row.type = "button";
								row.tabIndex = -1;
								row.setAttribute("role", "option");
								row.className =
									"block w-full rounded px-2 py-1.5 text-left hover:bg-gray-100 aria-selected:bg-gray-100 dark:hover:bg-gray-800 dark:aria-selected:bg-gray-800";
								row.textContent = item.label;
								row.onmousedown = (event) =>
									event.preventDefault();
								row.onclick = () => current.command(item);
								popup.append(row);
							}
							if (!current.items.length)
								popup.textContent = "Блоки не найдены";
							highlight();
						}
						return {
							onStart(props) {
								popup = document.createElement("div");
								popup.id = id;
								popup.setAttribute("role", "listbox");
								popup.setAttribute(
									"aria-label",
									"Добавить блок",
								);
								popup.className =
									"z-50 max-h-64 w-56 overflow-auto rounded-lg border bg-white p-1 text-sm shadow-lg dark:border-gray-700 dark:bg-gray-900";
								anchor = props.editor.view.dom;
								anchor.setAttribute("aria-controls", id);
								unmount = props.mount(popup);
								renderItems(props);
							},
							onUpdate: renderItems,
							onKeyDown({ event, view }) {
								if (
									event.key === "Escape" ||
									event.key === "Tab"
								) {
									if (event.key === "Tab")
										exitSuggestion(view, key);
									return event.key === "Escape";
								}
								if (!current?.items.length || event.isComposing)
									return false;
								if (event.key === "Enter") {
									current.command(current.items[index]!);
									return true;
								}
								if (
									event.key !== "ArrowUp" &&
									event.key !== "ArrowDown"
								)
									return false;
								index =
									(index +
										(event.key === "ArrowUp" ? -1 : 1) +
										current.items.length) %
									current.items.length;
								highlight();
								return true;
							},
							onExit() {
								unmount?.();
								anchor?.removeAttribute("aria-controls");
								anchor?.removeAttribute(
									"aria-activedescendant",
								);
							},
						};
					},
				}),
			];
		},
	});
}
