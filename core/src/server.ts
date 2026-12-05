import { app, INDEX } from "./app.ts";
import { env, redactProxy } from "./env.ts";
import { startScheduler } from "./services/jobs.ts";
import { initCacheWorker } from "./services/cacheWorker.ts";

app.listen(env.port);

console.log(`Listening on ${app.server?.url}`);
console.log(env.outboundProxy
	? `gelbooru requests go through ${redactProxy(env.outboundProxy)}`
	: "gelbooru requests go direct (OUTBOUND_PROXY is not set)");
if (!(await INDEX.exists()))
	console.warn(`No frontend build found. Run "bun run build" first.`);

startScheduler().catch(error => console.error("scheduler failed to start", error));
initCacheWorker().catch(error => console.error("cache worker failed to start", error));
