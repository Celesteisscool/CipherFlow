/* CipherFlow share-link encoder ------------------------------------------------
 * A graph can travel in a URL fragment: `#g=<version><codec><base64url>`. A fragment is
 * never sent to the server, so a link works on Pages, on a local server or from a downloaded
 * copy without uploading anything. The editor and CipherFlow Simple both build links with
 * this file, so the format has one encoder; the editor keeps its own validating parser.
 *
 * The JSON is compressed with deflate when that makes it smaller and the browser has
 * CompressionStream, and left as plain UTF-8 base64url (`u`) otherwise. The size limits and
 * the human-facing messages stay on each page: a link's length depends on what the page puts
 * in the graph, not on the codec.
 */
(() => {
"use strict";

const VERSION = "1";
const encoder = new TextEncoder();

// Base64url without padding, in chunks small enough for String.fromCharCode.apply. A typed
// array can be hundreds of kilobytes, and spreading it in one call overflows the stack.
function b64Url(bytes) {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64Url(text) {
    const normal = String(text).replace(/-/g, "+").replace(/_/g, "/");
    const pad = normal.length % 4 ? "=".repeat(4 - (normal.length % 4)) : "";
    const binary = atob(normal + pad);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
}

async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

// The payload that goes after `#g=` (the caller adds the name). The result starts with the
// version, so a later format can be refused before the bytes are decoded.
async function encodeGraph(graph) {
    const raw = encoder.encode(JSON.stringify(graph));
    let codec = "u";
    let body = raw;
    if (typeof CompressionStream === "function") {
        try {
            const packed = await deflate(raw);
            if (packed.length < raw.length) {
                codec = "d";
                body = packed;
            }
        } catch { /* fall back to the uncompressed form */ }
    }
    return VERSION + codec + b64Url(body);
}

const api = {VERSION, b64Url, unb64Url, encodeGraph};
if (typeof window !== "undefined") window.CipherFlowShare = api;
else globalThis.CipherFlowShare = api;
})();
