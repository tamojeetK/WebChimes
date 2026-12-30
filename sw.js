/*
 * Offline copy. Code comes from the network when there is one, so a new release
 * shows up straight away; pictures, sounds and fonts come from the cache first.
 * Rename CACHE when a picture or sound changes.
 */
const CACHE = "webchimes-1";
const CODE = ["./", "./index.html", "./style.css", "./main.js", "./songs.js", "./follow.js", "./record.js"];
const MEDIA = [
    ...["A1", "Bb1", "C1", "D1", "Eb1", "Eb2", "F1", "F2", "G2"].map((n) => `./audio/${n}.mp3`),
    "./img/board.webp", "./img/page.webp", "./img/frog.gif",
    "./img/favicon_io/favicon-32x32.png", "./img/favicon_io/site.webmanifest",
];
const PATIENCE = 3000; // ms to wait on a weak signal before using the copy

self.addEventListener("install", (e) => {
    e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...CODE, ...MEDIA])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
    // Other projects share this origin, so only clear out our own old copies.
    e.waitUntil(caches.keys()
        .then((names) => Promise.all(names.filter((n) => n.startsWith("webchimes-") && n !== CACHE).map((n) => caches.delete(n))))
        .then(() => self.clients.claim()));
});

async function keep(request, response) {
    if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
    return response;
}

async function codeFirstFromNetwork(request) {
    const copy = await caches.match(request, { ignoreSearch: true });
    const fresh = fetch(request).then((r) => keep(request, r));
    if (!copy) return fresh;
    fresh.catch(() => {});
    const late = new Promise((done) => setTimeout(done, PATIENCE, copy));
    return Promise.race([fresh, late]).catch(() => copy);
}

async function cacheFirst(request) {
    return (await caches.match(request)) || keep(request, await fetch(request));
}

self.addEventListener("fetch", (e) => {
    const { request } = e;
    // <audio> asks for byte ranges, which a cached whole file can't answer.
    if (request.method !== "GET" || request.headers.has("range")) return;
    const url = new URL(request.url);
    const font = /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
    if (url.origin !== location.origin && !font) return;
    const media = font || /\.(mp3|webp|gif|png|ico)$/.test(url.pathname);
    e.respondWith(media ? cacheFirst(request) : codeFirstFromNetwork(request));
});
