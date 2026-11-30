export type AssetKind = "file" | "image" | "folder";
export type Asset = { path: string; url: string; name: string };
export type DirectoryEntry = {
	name: string;
	isDirectory: boolean;
	size: number;
};
// The file server decodes paths before using them; accept only literal path segments.
// eslint-disable-next-line no-control-regex
const invalidSegment = /[\\/%?<>"#\u0000-\u001f\u007f]/;

export function filePath(value: string) {
	const path = value.trim().replace(/^\/+|\/+$/g, "");
	const parts = path ? path.split("/") : [];
	if (
		parts.some(
			(part) =>
				!part || /^\.{1,2}$/.test(part) || invalidSegment.test(part),
		)
	) {
		throw new Error("Недопустимый путь к файлу или папке");
	}
	return `/${parts.join("/")}`;
}

export function encodedPath(path: string) {
	return filePath(path).split("/").map(encodeURIComponent).join("/");
}

export function localAssetPath(value: string, base: string) {
	try {
		const origin = base.replace(/\/+$/, "");
		if (!origin || !value.startsWith(`${origin}/`)) return;
		return filePath(decodeURIComponent(value.slice(origin.length)));
	} catch {
		return undefined;
	}
}

export function isImage(name: string) {
	return /\.(?:avif|webp|png|jpe?g|gif|bmp|ico|svg)$/i.test(name);
}

export function isPdf(name: string) {
	return /\.pdf$/i.test(name);
}

export function compatibleName(name: string) {
	const cleaned = Array.from(name.trim(), (char) =>
		invalidSegment.test(char) ? "_" : char,
	).join("");
	if (!cleaned || /^\.{1,2}$/.test(cleaned))
		throw new Error("Недопустимое имя файла");
	return cleaned;
}

export function availableName(name: string, occupied: Set<string>) {
	const dot = name.lastIndexOf(".");
	const stem = dot > 0 ? name.slice(0, dot) : name;
	const ext = dot > 0 ? name.slice(dot) : "";
	let candidate = name;
	for (let i = 2; occupied.has(candidate); i++)
		candidate = `${stem} (${i})${ext}`;
	occupied.add(candidate);
	return candidate;
}
