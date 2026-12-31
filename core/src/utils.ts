import { fetch as nbFetch } from "netbun";
import { env } from "./env.ts";

export function safeParse(str: string): any {
	try {
		return JSON.parse(str);
	} catch {
		return null;
	}
}

export function last<T>(arr: T[]): T | undefined {
	return arr[arr.length - 1];
}

export function range(from: number, to: number) {
	const r: number[] = [];
	for (let i = from; i < to; ++i)
		r.push(i);
	return r;
}

export function chunk<T>(a: T[], chunksize: number): T[][] {
	const r: T[][] = [];
	for (let i = 0; i < a.length; i += chunksize){
		r.push(a.slice(i, i + chunksize));
	}
	return r;
}

export function sleep(ms: number) {
	return new Promise(resolve => setTimeout(resolve, ms));
}

export type TelegramResponse = { ok: true, result?: unknown } | { ok: false, description?: string, error_code?: number, raw?: string };

/** Files in a multipart body travel as they are, everything else structured has to be JSON inside its field */
function multipart(payload: Record<string, unknown>) {
	const form = new FormData();
	for (const [key, value] of Object.entries(payload)) {
		if (value === undefined || value === null) continue;
		if (value instanceof File) form.append(key, value, value.name);
		else form.append(key, typeof value === "object" ? JSON.stringify(value) : String(value));
	}
	return form;
}

/** Calls the bot API. A File anywhere in the payload is uploaded. */
export async function tg(command: string, payload: Record<string, unknown>, token = env.tgToken): Promise<TelegramResponse> {
	const upload = Object.values(payload).some(value => value instanceof File);
	const response = await fetch(`https://api.telegram.org/bot${token}/${command}`, {
		method: "POST",
		...(upload
			? { body: multipart(payload) }
			: { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
	});
	const raw = await response.text();
	const parsed = safeParse(raw);
	if (parsed && typeof parsed.ok === "boolean") return parsed;
	return { ok: false, raw };
}

export function tgReport(message: string, token?: string) {
	return tg("sendMessage", {
		chat_id: env.tgTargetMe,
		text: message
	}, token);
}

export function parseTelegramTarget(raw: string): string | number | null {
	const trimmed = raw.trim();
	if (trimmed.startsWith("@")) return trimmed;
	const parsed = parseInt(trimmed, 10);
	return isNaN(parsed) ? null : parsed;
}

//https://github.com/edwmurph/escape-markdown/blob/master/index.js
export function escapeMarkdown(raw: string){
	const substitutions: Record<string, string> = {'*': '\\*','#': '\\#','(': '\\(',')': '\\)','[': '\\[',']': '\\]',_: '\\_','\\': '\\\\','+': '\\+','-': '\\-','`': '\\`','<': '&lt;','>': '&gt;','&': '&amp;', '.': '\\.'};

	return raw.replace(/./g, m => substitutions[m] ?? m);
}

/**
 * Fetch for everything that talks to gelbooru: grabber API calls, media, /proxie/ and /resize.
 * Goes through OUTBOUND_PROXY when configured. socks proxies are tunnelled by netbun with
 * DNS resolved on the proxy side; http(s) proxies are handed to Bun's native fetch.
 * Telegram calls deliberately don't use this.
 */
export function felch(url: string, params: RequestInit = {}): Promise<Response> {
	if (!env.outboundProxy) return fetch(url, params);
	return nbFetch(url, {
		...params,
		proxy: env.outboundProxy,
	} as any) as Promise<Response>;
}

export function hostAllowed(host: string, allowed: string[]) {
	const h = host.toLowerCase();
	return allowed.some(a => h === a || h.endsWith(`.${a}`));
}
