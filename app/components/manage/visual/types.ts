import type { Asset, AssetKind } from "./assets";

export type PageOption = {
	slug: string;
	label: string;
	title?: string;
	description?: string;
};
export type AssetRequest = {
	kind: AssetKind;
	path?: string;
	multiple?: boolean;
	apply: (assets: Asset[]) => void;
};
