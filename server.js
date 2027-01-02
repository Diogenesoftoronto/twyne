import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream";
import { constants as zlibConstants, createGzip } from "node:zlib";
import { installLiveVoiceRelay } from "./scripts/live-voice-relay.mjs";
import { redirectCanonicalHost } from "./scripts/canonical-host.mjs";
import { rejectMissingBuildAsset } from "./scripts/static-miss.mjs";
import {
  TWYNE_PUBLIC_ORIGIN,
  convexHostLookup,
  createHostResolver,
  routeCustomDomain,
} from "./scripts/custom-domain-routing.mjs";

// Railway terminates TLS at its edge. Let Qwik validate browser origins using
// the edge's protocol rather than the container's internal HTTP connection.
// Keep explicit deployment overrides and local direct-server behavior intact.
if (process.env.RAILWAY_ENVIRONMENT_ID && !process.env.PROTOCOL_HEADER) {
  process.env.PROTOCOL_HEADER = "x-forwarded-proto";
}

const DIST_ROOT = fileURLToPath(new URL("./dist/", import.meta.url));
const ROOT_FILE_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "application/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".mp4": "video/mp4",
  ".pack": "application/octet-stream",
  ".svg": "image/svg+xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".vtt": "text/vtt; charset=utf-8",
  ".wasm": "application/wasm",
};

function acceptsGzip(header = "") {
  return header
    .toLowerCase()
    .split(",")
    .some((encoding) => {
      const [name, ...parameters] = encoding.trim().split(";");
      if (name.trim() !== "gzip") return false;
      const quality = parameters.find((parameter) =>
        /^\s*q\s*=/.test(parameter),
      );
      return quality === undefined || Number(quality.split("=")[1]) > 0;
    });
}

/**
 * Gzip server-rendered HTML. Railway's edge forwards responses as they are,
 * so the editor shell (~130 kB of markup and resumable state) otherwise
 * crosses the network uncompressed. Each write is sync-flushed so streamed
 * SSR still reaches the browser chunk by chunk.
 */
function compressHtmlResponses(req, res) {
  if (req.method === "HEAD" || !acceptsGzip(req.headers["accept-encoding"]))
    return;
  const write = res.write.bind(res);
  const end = res.end.bind(res);
  let decided = false;
  let gzip = null;
  const start = () => {
    if (decided) return gzip;
    decided = true;
    const type = String(res.getHeader("Content-Type") ?? "");
    if (
      res.headersSent ||
      !/^text\/html/i.test(type) ||
      res.getHeader("Content-Encoding") ||
      res.statusCode === 204 ||
      res.statusCode === 304
    )
      return null;
    res.removeHeader("Content-Length");
    res.setHeader("Content-Encoding", "gzip");
    const vary = String(res.getHeader("Vary") ?? "");
    if (!/accept-encoding/i.test(vary))
      res.setHeader(
        "Vary",
        vary ? `${vary}, Accept-Encoding` : "Accept-Encoding",
      );
    gzip = createGzip({ flush: zlibConstants.Z_SYNC_FLUSH });
    gzip.on("data", (chunk) => {
      if (!write(chunk)) gzip.pause();
    });
    res.on("drain", () => gzip.resume());
    gzip.on("end", () => end());
    gzip.on("error", () => res.destroy());
    return gzip;
  };
  res.write = (chunk, encoding, callback) => {
    const stream = start();
    if (!stream) return write(chunk, encoding, callback);
    if (typeof encoding === "function") [callback, encoding] = [encoding];
    const ok = stream.write(chunk, encoding, callback);
    if (!ok) stream.once("drain", () => res.emit("drain"));
    return ok;
  };
  res.end = (chunk, encoding, callback) => {
    if (typeof chunk === "function") [callback, chunk] = [chunk];
    if (typeof encoding === "function") [callback, encoding] = [encoding];
    const stream = start();
    if (!stream) return end(chunk, encoding, callback);
    if (callback) res.once("finish", callback);
    if (chunk != null) stream.end(chunk, encoding);
    else stream.end();
    return res;
  };
}

async function serveRootStaticFile(req, res, next) {
  if (req.method !== "GET" && req.method !== "HEAD") return next();

  const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
  let filename;
  try {
    filename = decodeURIComponent(pathname.slice(1));
  } catch {
    return next();
  }
  const launchMedia = /^assets\/launch\/the-room-(en|fr)\.(mp4|jpg|vtt)$/.test(
    filename,
  );
  const manualMedia =
    /^assets\/manual\/(roll-call|edited|newsreel|the-strike|sting|house-context|source-workspace|living-desk|writing-instruments)\.(mp4|jpg|vtt)$/.test(
      filename,
    );
  // The copy desk's words are most of its weight, and halve when compressed.
  const correctorAsset =
    /^assets\/(?:corrector\.worker|corrector|english)-[\w-]+\.(?:js|wasm|pack)$/.test(
      filename,
    );
  const buildAsset =
    correctorAsset ||
    /^(?:build\/q-[\w-]+\.js|assets\/[\w-]+-style\.css)$/.test(filename);
  // The public text editions linked from llms.txt live next to their routes.
  const markdownEdition = /^[a-z][a-z-]*\/index\.html\.md$/.test(filename);
  if (
    !filename ||
    (filename.includes("/") &&
      !launchMedia &&
      !manualMedia &&
      !buildAsset &&
      !markdownEdition) ||
    filename.includes("\\")
  ) {
    return next();
  }

  const filePath = join(DIST_ROOT, filename);
  try {
    const details = await stat(filePath);
    if (!details.isFile()) return next();

    const contentType = ROOT_FILE_TYPES[extname(filename).toLowerCase()];
    if (contentType) res.setHeader("Content-Type", contentType);
    const canCompress = buildAsset && details.size >= 1024;
    const gzip = canCompress && acceptsGzip(req.headers["accept-encoding"]);
    if (canCompress) res.setHeader("Vary", "Accept-Encoding");
    if (gzip) res.setHeader("Content-Encoding", "gzip");
    else res.setHeader("Content-Length", details.size);
    res.setHeader(
      "Cache-Control",
      buildAsset
        ? "public, max-age=31536000, immutable"
        : filename === "service-worker.js" || filename === "manifest.json"
          ? "no-cache"
          : "public, max-age=3600",
    );
    // The router's static middleware sends entire files. Native video seeking
    // needs byte ranges for the launch film and contextual manual videos.
    if ((launchMedia || manualMedia) && extname(filename) === ".mp4") {
      res.setHeader("Accept-Ranges", "bytes");
      if (req.method === "GET" && req.headers.range) {
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        let start = range?.[1] ? Number(range[1]) : 0;
        let end = range?.[2] ? Number(range[2]) : details.size - 1;
        if (range && !range[1] && range[2]) {
          start = Math.max(0, details.size - Number(range[2]));
          end = details.size - 1;
        }
        if (
          !range ||
          (!range[1] && !range[2]) ||
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start >= details.size ||
          end < start
        ) {
          res.setHeader("Content-Range", `bytes */${details.size}`);
          res.setHeader("Content-Length", 0);
          res.writeHead(416);
          return res.end();
        }
        end = Math.min(end, details.size - 1);
        res.setHeader("Content-Range", `bytes ${start}-${end}/${details.size}`);
        res.setHeader("Content-Length", end - start + 1);
        res.writeHead(206);
        const stream = createReadStream(filePath, { start, end });
        stream.on("error", () => res.destroy());
        res.on("close", () => stream.destroy());
        return stream.pipe(res);
      }
    }
    if (filename === "service-worker.js") {
      res.setHeader("Service-Worker-Allowed", "/");
    }
    res.writeHead(200);
    if (req.method === "HEAD") return res.end();
    const stream = createReadStream(filePath);
    if (gzip) pipeline(stream, createGzip(), res, () => {});
    else pipeline(stream, res, () => {});
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return next();
    next(error);
  }
}

// Writers' custom domains resolve through Convex. Without a Convex URL every
// non-Twyne host is a plain 404, which is also what unknown hosts get.
const convexUrl = process.env.PUBLIC_CONVEX_URL ?? process.env.VITE_CONVEX_URL;
const customDomainOptions = {
  resolve: convexUrl
    ? createHostResolver({ lookup: convexHostLookup(convexUrl) })
    : null,
  appHosts: (process.env.TWYNE_APP_HOSTS ?? "").split(",").filter(Boolean),
  twyneOrigin: process.env.TWYNE_PUBLIC_ORIGIN ?? TWYNE_PUBLIC_ORIGIN,
  log: (message, error) => console.error(message, error),
};

async function main() {
  try {
    const mod = await import("./server/entry.preview.js");
    const { router, notFound, staticFile } = mod.default ? mod.default : mod;

    const server = createServer(async (req, res) => {
      if (await routeCustomDomain(req, res, customDomainOptions)) return;
      if (redirectCanonicalHost(req, res)) return;
      serveRootStaticFile(req, res, (rootStaticError) => {
        if (rootStaticError) {
          console.error(rootStaticError);
          res.writeHead(500, { "Content-Type": "text/plain" });
          res.end("Internal Server Error");
          return;
        }

        if (staticFile) {
          staticFile(req, res, () => {
            if (rejectMissingBuildAsset(req, res)) return;
            compressHtmlResponses(req, res);
            router(req, res, () => {
              notFound(req, res, () => {
                res.writeHead(404, { "Content-Type": "text/plain" });
                res.end("Not Found");
              });
            });
          });
        } else {
          if (rejectMissingBuildAsset(req, res)) return;
          compressHtmlResponses(req, res);
          router(req, res, () => {
            notFound(req, res, () => {
              res.writeHead(404, { "Content-Type": "text/plain" });
              res.end("Not Found");
            });
          });
        }
      });
    });

    installLiveVoiceRelay(server);
    const port = parseInt(process.env.PORT || "3000", 10);
    server.listen(port, "0.0.0.0", () => {
      console.log(`Twyne server listening on 0.0.0.0:${port}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

main();
