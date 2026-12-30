/*
 * Record what you play, hear it back, and send it as a link. The whole tune is
 * inside the link, so nothing is uploaded anywhere.
 */
(() => {
    const $ = (id) => document.getElementById(id);
    const { tap, onPress, resize } = window.Kalimba;
    const KEYS = "asdfghjklqweruiop"; // position is what gets stored; don't reorder
    const MAX_NOTES = 500;
    const MAX_MS = 3 * 60 * 1000;
    const TICK = 10; // ms per unit of stored time

    let take = null; // { size, notes: [{ at, key }] }
    let state = "idle"; // idle, recording, ready, playing
    let shared = false;
    let startedAt = 0;
    let timers = [];

    /* ---------- link format: version, size, then (time since last, tine) ---------- */

    function encode({ size, notes }) {
        const bytes = [1, size];
        let last = 0;
        notes.forEach(({ at, key }) => {
            let gap = Math.round(at / TICK) - last;
            last += gap;
            for (; gap > 127; gap >>= 7) bytes.push((gap & 127) | 128);
            bytes.push(gap, KEYS.indexOf(key));
        });
        return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }

    // Links come from other people, so anything out of range is refused.
    function decode(text) {
        try {
            if (text.length > MAX_NOTES * 6) return null;
            const bytes = [...atob(text.replace(/-/g, "+").replace(/_/g, "/"))].map((c) => c.charCodeAt(0));
            const [version, size] = bytes;
            if (version !== 1 || (size !== 9 && size !== 17)) return null;
            const notes = [];
            let time = 0;
            for (let i = 2; i < bytes.length;) {
                let gap = 0;
                let shift = 0;
                while (bytes[i] & 128) {
                    gap |= (bytes[i++] & 127) << shift;
                    shift += 7;
                    if (shift > 14) return null;
                }
                gap |= bytes[i++] << shift;
                const tine = bytes[i++];
                if (!(tine < size)) return null;
                time += gap;
                notes.push({ at: time * TICK, key: KEYS[tine] });
            }
            if (!notes.length || notes.length > MAX_NOTES || time * TICK > MAX_MS + 1000) return null;
            return { size, notes };
        } catch (err) {
            return null;
        }
    }

    /* ---------- recording ---------- */

    function show(message) {
        const ready = state === "ready" && take;
        $("take").hidden = state === "idle";
        document.body.classList.toggle("taking", state !== "idle");
        $("take-stop").hidden = state !== "recording" && state !== "playing";
        ["take-play", "take-share", "take-learn"].forEach((id) => ($(id).hidden = !ready));
        $("take-close").hidden = state !== "ready";
        $("take-link").hidden = true;
        $("take-status").textContent = message;
        $("record").textContent = state === "recording" ? "Stop recording" : "Record a tune";
    }

    function clearTimers() {
        timers.forEach(clearTimeout);
        timers = [];
    }

    function record() {
        clearTimers();
        take = { size: window.Kalimba.size, notes: [] };
        shared = false;
        state = "recording";
        show("Recording. Play something");
        timers.push(setTimeout(stop, MAX_MS));
    }

    onPress((key, by) => {
        if (state !== "recording" || by !== "player") return;
        const now = performance.now();
        if (!take.notes.length) {
            // The clock starts on the first note, not on the button.
            startedAt = now;
            clearTimers();
            timers.push(setTimeout(stop, MAX_MS));
        }
        take.notes.push({ at: now - startedAt, key });
        $("take-status").textContent = `Recording, ${count(take)}`;
        if (take.notes.length === MAX_NOTES) stop();
    });

    const count = ({ notes }) => `${notes.length} ${notes.length === 1 ? "note" : "notes"}`;
    const summary = () => (shared ? `A tune for you, ${count(take)}` : `Your tune, ${count(take)}`);

    function stop() {
        clearTimers();
        if (state === "recording" && !take.notes.length) return close();
        // Someone may switch to 17 tines halfway through a recording.
        if (take.notes.some(({ key }) => KEYS.indexOf(key) >= 9)) take.size = 17;
        state = "ready";
        show(summary());
    }

    function play() {
        clearTimers();
        resize(take.size);
        state = "playing";
        show("Playing");
        take.notes.forEach(({ at, key }) => timers.push(setTimeout(tap, at + 150, key, "demo")));
        timers.push(setTimeout(stop, take.notes[take.notes.length - 1].at + 1500));
    }

    function close() {
        clearTimers();
        take = null;
        state = "idle";
        show("");
        if (location.hash.startsWith("#tune=")) history.replaceState(null, "", location.pathname + location.search);
        window.Follow.useSavedSize();
    }

    async function share() {
        const url = `${location.origin}${location.pathname}#tune=${encode(take)}`;
        if (navigator.share && matchMedia("(pointer: coarse)").matches) {
            try {
                await navigator.share({ title: "A tune on WebChimes", url });
                return;
            } catch (err) {
                if (err.name === "AbortError") return; // they closed the share sheet
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            $("take-status").textContent = "Link copied";
        } catch (err) {
            $("take-link").value = url;
            $("take-link").hidden = false;
            $("take-link").select();
            $("take-status").textContent = "Copy this link";
        }
    }

    // Notes struck together become one step; gaps become beats at 100 bpm.
    function learn() {
        const steps = [];
        take.notes.forEach(({ at, key }) => {
            const last = steps[steps.length - 1];
            if (last && at - last.at < 45) {
                if (!last.keys.includes(key)) last.keys.push(key);
            } else steps.push({ at, keys: [key] });
        });
        steps.forEach((s, i) => (s.beats = i + 1 < steps.length ? (steps[i + 1].at - s.at) / 600 : 1));
        const song = { title: shared ? "A tune for you" : "Your tune", bpm: 100, size: take.size, steps };
        window.Follow.open(song);
    }

    function readLink() {
        if (!location.hash.startsWith("#tune=")) return;
        clearTimers();
        take = decode(location.hash.slice(6));
        shared = true;
        state = "ready";
        if (take) resize(take.size);
        show(take ? summary() : "This link is incomplete, so the tune can’t be played");
    }

    $("record").addEventListener("click", () => (state === "recording" ? stop() : record()));
    $("take-stop").addEventListener("click", stop);
    $("take-play").addEventListener("click", play);
    $("take-share").addEventListener("click", share);
    $("take-learn").addEventListener("click", learn);
    $("take-close").addEventListener("click", close);
    window.addEventListener("hashchange", readLink);
    // Opening a song puts the tune away, but keeps it for when the song closes.
    document.addEventListener("follow:open", () => {
        if (state === "recording" || state === "playing") stop();
        $("take").hidden = true;
    });
    document.addEventListener("follow:close", () => {
        if (state === "ready") {
            if (take) resize(take.size);
            show(take ? summary() : "");
        }
    });
    readLink();
})();
