import { resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "../..");

function int(raw: string | undefined, fallback: number) {
	const parsed = parseInt(raw ?? "", 10);
	return isNaN(parsed) ? fallback : parsed;
}

const PROXY_PROTOCOLS = ["socks5:", "socks4:", "http:", "https:"];

/**
 * netbun silently falls back to a direct connection when it can't parse the proxy,
 * so a typo would leak gelbooru traffic. Refuse to start instead.
 */
function outboundProxy(raw: string | undefined) {
	const value = raw?.trim();
	if (!value) return null;
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw new Error(`OUTBOUND_PROXY is not a valid URL: "${value}". Expected e.g. socks5://127.0.0.1:9050`);
	}
	if (!PROXY_PROTOCOLS.includes(url.protocol) || !url.hostname || !url.port)
		throw new Error(`OUTBOUND_PROXY must be socks5://, socks4://, http:// or https:// with a host and port, got "${value}"`);
	return value;
}

/** For logs: the proxy URL without credentials */
export function redactProxy(value: string) {
	const url = new URL(value);
	return `${url.protocol}//${url.username ? "***@" : ""}${url.host}`;
}

function list(raw: string | undefined) {
	return (raw ?? "").split(",").map(s => s.trim()).filter(Boolean);
}

function required(name: string) {
	const value = Bun.env[name];
	if (!value) throw new Error(`${name} is not set (see .env.example)`);
	return value;
}

export const env = {
	port: parseInt(Bun.env.PORT || "7780", 10),
	dbConnection: required("DB_CONNECTION"),
	/** Public origin of the dashboard, used to build /resize URLs handed to Telegram */
	publicUrl: (Bun.env.PUBLIC_URL || "").replace(/\/$/, ""),
	corsOrigins: list(Bun.env.CORS_ORIGIN),
	resizeHosts: list(Bun.env.RESIZE_HOSTS || "gelbooru.com").map(h => h.toLowerCase()),
	/** Every request to gelbooru (API, media, /proxie/, /resize) goes through this when set */
	outboundProxy: outboundProxy(Bun.env.OUTBOUND_PROXY),
	tgToken: Bun.env.TG_TOKEN || "",
	tgTargetMe: Bun.env.TG_TARGET_ME || "",

	/** Where cached media lives; relative paths resolve against the repository root */
	cacheDir: resolve(REPO_ROOT, Bun.env.CACHE_DIR || "cache"),
	/** Pause between worker checks */
	cacheIntervalMs: Math.max(int(Bun.env.CACHE_INTERVAL_SEC, 12), 2) * 1000,
	/** Posts downloaded per check, one after another */
	cacheBatch: Math.max(int(Bun.env.CACHE_BATCH, 10), 1),
	/** Files larger than this are skipped (mostly huge animated originals) */
	cacheMaxBytes: Math.max(int(Bun.env.CACHE_MAX_MB, 200), 1) * 1024 * 1024,
	/** Initial worker state when nothing was saved from the dashboard yet */
	cacheWorkerDefault: (Bun.env.CACHE_WORKER || "on").toLowerCase() !== "off",
	/** Key for signed /media URLs. Random per process when unset, which only invalidates open pages on restart. */
	mediaSecret: Bun.env.MEDIA_SECRET || ""
};

if (!env.publicUrl)
	console.warn("PUBLIC_URL is not set: Telegram will not be able to reach the /resize image proxy");
