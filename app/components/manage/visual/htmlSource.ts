import { decodeHTMLAttribute } from "entities";

type Attribute = {
	name: string;
	value: string | undefined;
	start: number;
	end: number;
};

const quote = (value: string) =>
	'"' +
	value
		.replaceAll("&", "&amp;")
		.replaceAll('"', "&quot;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll("\r", "&#13;")
		.replaceAll("\n", "&#10;") +
	'"';

export function readHtmlBlock(raw: string) {
	const opening = /^<(img|a)(?=[\s/>])/i.exec(raw);
	if (!opening) return;
	const tag = opening[1]!.toLowerCase();
	const attribute =
		/[ \t\r\n]+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y;
	const attributes: Attribute[] = [];
	let end = opening[0].length;
	while (true) {
		attribute.lastIndex = end;
		const match = attribute.exec(raw);
		if (!match) break;
		const value = match[2] ?? match[3] ?? match[4];
		attributes.push({
			name: match[1]!.toLowerCase(),
			value: value == null ? undefined : decodeHTMLAttribute(value),
			start: end + match[0].indexOf(match[1]!),
			end: attribute.lastIndex,
		});
		end = attribute.lastIndex;
	}
	const close = /^\s*\/?>/.exec(raw.slice(end));
	if (!close) return;
	const rest = raw.slice(end + close[0].length);
	if (
		rest.trim() &&
		(tag === "img" ||
			!/^(?:(?!<\/?a(?:\s|>))[\s\S])*<\/a\s*>\s*$/i.test(rest))
	)
		return;
	const get = (name: string) =>
		attributes.find((item) => item.name === name)?.value;
	if (
		tag === "img"
			? get("src") == null
			: get("href") == null && get("ahref") == null
	)
		return;
	return {
		tag,
		get,
		label: tag === "a" ? rest.replace(/<\/a\s*>\s*$/i, "").trim() : "",
		write(name: string, value: string, replace = name) {
			const existing = attributes.find((item) => item.name === replace);
			const next = `${name}=${quote(value)}`;
			return existing
				? raw.slice(0, existing.start) + next + raw.slice(existing.end)
				: raw.slice(0, end) + ` ${next}` + raw.slice(end);
		},
	};
}
