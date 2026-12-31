import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type MediaFormat = {
	isImage: boolean,
	format: string,
	mime: string
};

/**
 * Downscales an image or video to fit w×h via ffmpeg. Videos are re-encoded to h264/aac mp4.
 * Throws when ffmpeg fails, so callers never serve an empty file as a success.
 */
export async function resize(source: ArrayBuffer | { path: string }, meta: MediaFormat, [w, h] = [1280, 1280]) {
	const width = `iw*min(1\\,min(${w}/iw\\,${h}/ih))`;
	// x264 refuses odd dimensions
	const scale = meta.isImage ? `scale=${width}:-1` : `scale=trunc(${width}/2)*2:-2`;
	const videoFlags = [
		"-acodec", "aac",
		"-vcodec", "libx264",
		"-preset", "veryfast",
		// gifs and some webms would otherwise become 4:4:4, which phones can't play
		"-pix_fmt", "yuv420p",
		"-movflags", "+faststart"
	];

	// Files rather than pipes: mp4 has its index at either end, so reading and writing it needs seeking
	const dir = await mkdtemp(join(tmpdir(), "prinzeugen-resize-"));
	try {
		const output = join(dir, "out");
		let input: string;
		if ("path" in source) {
			input = source.path;
		} else {
			input = join(dir, "in");
			await Bun.write(input, source);
		}

		const ffmpeg = Bun.spawn(
			[
				"ffmpeg",
				"-i", input,
				"-vf", scale,
				...(meta.isImage ? [] : videoFlags),
				"-f", meta.format,
				output
			],
			{ stdin: "ignore", stdout: "ignore", stderr: "inherit" }
		);
		const exitCode = await ffmpeg.exited;
		const file = Bun.file(output);
		if (exitCode !== 0 || !(await file.exists()) || file.size === 0)
			throw new Error(`ffmpeg failed to resize (exit code ${exitCode})`);
		return new Uint8Array(await file.arrayBuffer());
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

export type VideoDetails = { width?: number, height?: number, duration?: number };

/** Telegram doesn't measure uploaded videos; without these some clients show them square. Best effort. */
export async function probeVideo(source: string | Uint8Array<ArrayBuffer>): Promise<VideoDetails> {
	try {
		const piped = typeof source !== "string";
		const ffprobe = Bun.spawn(
			[
				"ffprobe", "-v", "error",
				"-select_streams", "v:0",
				"-show_entries", "stream=width,height:format=duration",
				"-of", "json",
				piped ? "pipe:0" : source
			],
			{ stdin: piped ? source : "ignore", stdout: "pipe", stderr: "ignore" }
		);
		const { streams, format } = JSON.parse(await new Response(ffprobe.stdout as ReadableStream<Uint8Array>).text());
		const details: VideoDetails = {};
		if (streams?.[0]?.width && streams[0].height) {
			details.width = streams[0].width;
			details.height = streams[0].height;
		}
		const duration = Math.round(parseFloat(format?.duration));
		if (duration > 0) details.duration = duration;
		return details;
	} catch {
		return {};
	}
}

// https://gist.github.com/DusanBrejka/35238dccb5cefcc804de1c5a218ee004
const imageFormats: Record<string, string> = {
	"image/webp": "webp",
	"image/vnd.microsoft.icon": "ico",
	"image/png": "apng",
	"image/jpeg": "mjpeg"
};
const videoFormats: Record<string, string> = {
	"image/gif": "gif",
	"video/3gpp2": "3g2",
	"video/3gpp": "3gp",
	"video/mpeg": "vob",
	"video/x-flv": "live_flv",
	"video/x-h261": "h261",
	"video/x-h263": "h263",
	"video/mp4": "mp4",
	"video/x-m4v": "m4v",
	"video/x-matroska": "matroska",
	"video/webm": "matroska,webm",
	"video/x-mjpeg": "mjpeg_2000",
	"video/MP2T": "mpegtsraw",
	"video/x-nut": "nut",
	"video/ogg": "ogv",
	"application/vnd.rn-realmedia": "rm",
};

export function detectFormat(mime: string | null): MediaFormat | null {
	if (!mime) return null;
	const bare = mime.split(";")[0]!.trim();

	const imageFormat = imageFormats[bare];
	if (imageFormat) {
		return { isImage: true, format: imageFormat, mime: bare };
	}

	if (videoFormats[bare]) {
		return { isImage: false, format: "mp4", mime: "video/mp4" };
	}

	return null;
}
