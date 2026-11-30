import module from "node:module";
import readline from "node:readline";
import { pathToFileURL } from "node:url";

const IPC_PREFIX = "__PARCEL_RSC_WORKER_IPC__";

// Route any user-module stdout logs to stderr so the JSON IPC channel stays clean.
console.log = (...args: unknown[]): void => {
  console.error(...args);
};
console.info = (...args: unknown[]): void => {
  console.error(...args);
};
console.debug = (...args: unknown[]): void => {
  console.error(...args);
};

interface PrerenderWorkerRequest {
  bundlePath: string;
  outDir: string;
  onlyRoutes?: string[];
}

interface PrerenderWorkerResponse {
  ok: boolean;
  error?: string;
  rssBytes: number;
  runCount: number;
}

interface PrerenderModule {
  __parcelRscPrerender?: (opts: {
    outDir: string;
    onlyRoutes?: string[];
  }) => Promise<void>;
}

type RegisterHooksFn = (hooks: {
  resolve?: (
    specifier: string,
    context: unknown,
    nextResolve: (specifier: string, context?: unknown) => { url: string }
  ) => { url: string };
}) => void;

const registerHooks = (module as unknown as { registerHooks?: RegisterHooksFn })
  .registerHooks;

if (typeof registerHooks !== "function") {
  // Older Node versions without synchronous module.registerHooks fall back to one-shot node.
  process.exit(2);
}

let currentDistUrlPrefix = "";
let currentRevision = 0;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    if (
      currentDistUrlPrefix &&
      currentRevision > 0 &&
      resolved.url.startsWith(currentDistUrlPrefix)
    ) {
      const url = new URL(resolved.url);
      url.searchParams.set("__parcel_rev", String(currentRevision));
      return { ...resolved, url: url.href };
    }
    return resolved;
  },
});

function clearParcelGlobals(): void {
  const g = globalThis as Record<string, unknown>;
  for (const key of Object.keys(g)) {
    if (
      key.startsWith("parcelRequire") ||
      key === "__PARCEL_RSC_PRERENDERED__" ||
      key === "__PARCEL_RSC_PRERENDER_FN__"
    ) {
      delete g[key];
    }
  }
}

function writeResponse(res: PrerenderWorkerResponse): void {
  process.stdout.write(`\n${IPC_PREFIX}${JSON.stringify(res)}\n`);
}

async function main(): Promise<void> {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  let runCount = 0;

  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) continue;

    try {
      const req = JSON.parse(line) as PrerenderWorkerRequest;
      runCount += 1;
      currentRevision += 1;

      const distUrl = pathToFileURL(req.outDir).href;
      currentDistUrlPrefix = distUrl.endsWith("/") ? distUrl : `${distUrl}/`;

      clearParcelGlobals();

      const bundleUrl = new URL(pathToFileURL(req.bundlePath).href);
      bundleUrl.searchParams.set("__parcel_rev", String(currentRevision));

      await import(bundleUrl.href);
      const prerenderFn = Reflect.get(
        globalThis,
        "__PARCEL_RSC_PRERENDER_FN__"
      ) as PrerenderModule["__parcelRscPrerender"];
      if (typeof prerenderFn !== "function") {
        throw new Error(
          `Expected "${req.bundlePath}" to register __PARCEL_RSC_PRERENDER_FN__.`
        );
      }

      await prerenderFn({
        outDir: req.outDir,
        onlyRoutes: req.onlyRoutes,
      });

      writeResponse({
        ok: true,
        rssBytes: process.memoryUsage().rss,
        runCount,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? (err.stack ?? err.message) : String(err);
      writeResponse({
        ok: false,
        error: message,
        rssBytes: process.memoryUsage().rss,
        runCount,
      });
    }
  }
}

void main();
