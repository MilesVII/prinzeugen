import { basename } from "node:path";
import { stat } from "node:fs/promises";
import { resize, detectFormat, probeVideo, type VideoDetails } from "../resize.ts";
import { cachePath } from "./media.ts";

export type UploadType = "img" | "gif" | "vid";
export type Upload = { type: UploadType, file: File, details: VideoDetails };

/** What bots may upload: https://core.telegram.org/bots/api#sending-files */
const MB = 1024 * 1024;
const UPLOAD_LIMITS: Record<UploadType, number> = { img: 10 * MB, gif: 50 * MB, vid: 50 * MB };

/** Formats Telegram shows properly without conversion. webm isn't one: it would arrive as a document. */
const SENDABLE: Record<string, UploadType> = {
	jpg: "img",
	jpeg: "img",
	png: "img",
	webp: "img",
	gif: "gif",
	mp4: "vid"
};

const megabytes = (bytes: number) => `${(bytes / MB).toFixed(1)} MB`;

/** The cached file as it is, or the reason it can't be sent that way */
export async function cachedUpload(name: string): Promise<Upload | string> {
	const path = cachePath(name);
	const info = await stat(path).catch(() => null);
	if (!info?.isFile()) return "Cached file is missing";

	const ext = name.split(".").at(-1) ?? "";
	const type = SENDABLE[ext];
	if (!type) return `Not sent as is: .${ext} needs conversion`;
	if (info.size > UPLOAD_LIMITS[type])
		return `Not sent as is: ${megabytes(info.size)} is over the upload limit`;

	const source = Bun.file(path);
	return {
		type,
		file: new File([await source.arrayBuffer()], basename(path), { type: source.type }),
		details: type === "img" ? {} : await probeVideo(path)
	};
}

/** The cached file downscaled (videos and gifs become h264 mp4), or the reason it can't be sent */
export async function resizedUpload(name: string): Promise<Upload | string> {
	const path = cachePath(name);
	const format = detectFormat(Bun.file(path).type);
	if (!format) return "Can't resize this file type";

	let bytes: Uint8Array<ArrayBuffer>;
	try {
		bytes = await resize({ path }, format);
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	}

	const type: UploadType = format.isImage ? "img" : "vid";
	if (bytes.byteLength > UPLOAD_LIMITS[type])
		return `Still ${megabytes(bytes.byteLength)} after resizing, over the upload limit`;

	const fileName = format.isImage ? name : name.replace(/\.[^.]+$/, ".mp4");
	return {
		type,
		file: new File([bytes], fileName, { type: format.mime }),
		details: format.isImage ? {} : await probeVideo(bytes)
	};
}
