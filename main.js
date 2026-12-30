/*
 * The instrument. Every tine is a .main-keys element paired with an <audio>
 * element through data-key. Keyboard, touch, mouse and the follow-along all end
 * up in Kalimba.press(), so there is one way to make a sound.
 */
window.Kalimba = (() => {
    const board = document.getElementById("main");
    const listeners = [];
    const tines = {};

    // What each recording actually sounds like, as MIDI note numbers.
    const PITCH = { a: 75, s: 72, d: 69, f: 65, g: 63, h: 67, j: 70, k: 74, l: 77 };
    // The optional outer tines have no recordings of their own. Each borrows
    // one from above, raised by this many semitones.
    const OUTER = {
        r: ["l", 2], u: ["l", 4], e: ["l", 5], i: ["l", 7],
        w: ["k", 12], o: ["a", 12], q: ["l", 12], p: ["l", 14],
    };
    let size = 9;
    const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
    const noteName = (midi) => NAMES[((midi % 12) + 12) % 12];

    document.querySelectorAll(".main-keys").forEach((el) => {
        const key = el.dataset.key;
        const [recording, raise] = OUTER[key] || [key, 0];
        tines[key] = {
            key,
            el,
            outer: key in OUTER,
            recording,
            raise,
            label: el.querySelector(".note"),
            audio: document.querySelector(`audio[data-key="${recording}"]`),
            pitch: PITCH[recording] + raise,
            shift: 0,
            holds: 0,
            sample: null,
            voice: null,
        };
    });

    // The tines in play, left to right.
    const active = () => Object.values(tines).filter((t) => size === 17 || !t.outer);
    const playable = (key) => Boolean(tines[key]) && (size === 17 || !tines[key].outer);

    /* ---------- sound ---------- */

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    let ctx = null;
    let output = null;

    // Decoded samples start instantly and overlap, which phones can't do with
    // <audio>. Until they are ready (or if they can't load, as when the page is
    // opened straight from disk) the <audio> element plays instead.
    function loadSamples() {
        if (!AudioCtx || !OfflineCtx || location.protocol === "file:") return;
        const decoder = new OfflineCtx(1, 1, 44100);
        Object.values(tines).filter((t) => !t.outer).forEach(async (tine) => {
            try {
                const response = await fetch(tine.audio.src);
                if (!response.ok) return;
                const data = await response.arrayBuffer();
                const buffer = await new Promise((ok, fail) => decoder.decodeAudioData(data, ok, fail));
                const sample = { buffer, start: findAttack(buffer) };
                Object.values(tines).forEach((t) => t.recording === tine.key && (t.sample = sample));
            } catch (err) {
                console.warn(`Tine ${tine.key} is using its <audio> element:`, err);
            }
        });
    }

    // The recordings open with about 50ms of silence, which is felt as lag.
    function findAttack(buffer) {
        const data = buffer.getChannelData(0);
        let peak = 0;
        for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
        let i = 0;
        while (i < data.length && Math.abs(data[i]) < peak * 0.05) i++;
        return Math.max(0, i / buffer.sampleRate - 0.004);
    }

    function wakeAudio() {
        if (!AudioCtx) return;
        if (!ctx) {
            // Play even when an iPhone's silent switch is on, like a music app.
            if (navigator.audioSession) navigator.audioSession.type = "playback";
            ctx = new AudioCtx({ latencyHint: "interactive" });
            output = ctx.createDynamicsCompressor();
            output.connect(ctx.destination);
        }
        if (ctx.state !== "running") ctx.resume().catch(() => {});
    }

    function sound(tine) {
        const rate = Math.pow(2, (tine.raise + tine.shift) / 12);
        wakeAudio();

        if (!ctx || !tine.sample) {
            tine.audio.preservesPitch = tine.audio.webkitPreservesPitch = false;
            tine.audio.playbackRate = rate;
            tine.audio.currentTime = 0;
            tine.audio.play().catch(() => {});
            return;
        }

        const now = ctx.currentTime;
        if (tine.voice) tine.voice.gain.setTargetAtTime(0, now, 0.012);
        const source = ctx.createBufferSource();
        const volume = ctx.createGain();
        source.buffer = tine.sample.buffer;
        source.playbackRate.value = rate;
        source.connect(volume).connect(output);
        source.start(now, tine.sample.start);
        source.onended = () => volume.disconnect();
        tine.voice = volume;
    }

    // A metronome tick, `delay` seconds from now.
    function tick(delay, strong) {
        wakeAudio();
        if (!ctx) return;
        const when = ctx.currentTime + Math.max(0, delay);
        const wave = ctx.createOscillator();
        const volume = ctx.createGain();
        wave.frequency.value = strong ? 1500 : 1100;
        volume.gain.setValueAtTime(strong ? 0.16 : 0.08, when);
        volume.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
        wave.connect(volume).connect(output);
        wave.start(when);
        wave.stop(when + 0.06);
        wave.onended = () => volume.disconnect();
    }

    // How long sound takes to reach the player's ears, in seconds.
    const latency = () => (ctx ? ctx.outputLatency || ctx.baseLatency || 0 : 0);

    /* ---------- plucking ---------- */

    function press(key, by = "player") {
        if (!playable(key)) return;
        const tine = tines[key];
        sound(tine);
        tine.holds++;
        tine.el.classList.add("pressed");
        tine.el.classList.remove("ringing");
        listeners.forEach((fn) => fn(key, by));
    }

    function release(key) {
        const tine = tines[key];
        if (!tine || !tine.holds) return;
        if (--tine.holds) return;
        tine.el.classList.remove("pressed");
        void tine.el.offsetWidth; // restart the wobble
        tine.el.classList.add("ringing");
    }

    /* ---------- keyboard ---------- */

    const heldKeys = new Set();
    const typing = (el) => el.closest("input, textarea, select, dialog");

    document.addEventListener("keydown", (e) => {
        const key = e.key.toLowerCase();
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !playable(key)) return;
        if (typing(e.target) || heldKeys.has(key)) return;
        heldKeys.add(key);
        press(key);
    });

    document.addEventListener("keyup", (e) => {
        const key = e.key.toLowerCase();
        if (heldKeys.delete(key)) release(key);
    });

    /* ---------- touch and mouse ---------- */

    const pointers = new Map(); // pointerId -> key under that finger, or null

    // Each tine owns its full column plus a little below its tip, so thumbs
    // don't have to be precise.
    function tineAt(x, y) {
        for (const { key, el } of active()) {
            const box = el.parentElement.getBoundingClientRect();
            const tip = el.getBoundingClientRect().bottom;
            if (x >= box.left && x < box.right && y >= box.top - 12 && y <= tip + 18) return key;
        }
        return null;
    }

    board.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        const key = tineAt(e.clientX, e.clientY);
        pointers.set(e.pointerId, key);
        if (!key) return;
        press(key);
        if (e.pointerType === "touch" && navigator.vibrate) navigator.vibrate(8);
    });

    // Slide across the tines for a glissando.
    window.addEventListener("pointermove", (e) => {
        if (!pointers.has(e.pointerId)) return;
        const before = pointers.get(e.pointerId);
        const now = tineAt(e.clientX, e.clientY);
        if (now === before) return;
        if (before) release(before);
        if (now) press(now);
        pointers.set(e.pointerId, now);
    });

    function lift(e) {
        wakeAudio(); // phones only unlock sound when the finger lifts
        const key = pointers.get(e.pointerId);
        pointers.delete(e.pointerId);
        if (key) release(key);
    }
    window.addEventListener("pointerup", lift);
    window.addEventListener("pointercancel", lift);
    board.addEventListener("contextmenu", (e) => e.preventDefault());
    // Otherwise Chrome reads a fast slide as a fling and swallows the next tap.
    board.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });

    // Screen readers send a click with no pointer behind it.
    board.addEventListener("click", (e) => {
        const el = e.target.closest(".main-keys");
        if (el && e.detail === 0) tap(el.dataset.key);
    });

    function tap(key, by) {
        press(key, by);
        setTimeout(() => release(key), 160);
    }

    // Leaving the page mid-note would otherwise strand a tine down.
    window.addEventListener("blur", () => {
        heldKeys.forEach(release);
        heldKeys.clear();
        pointers.forEach((key) => key && release(key));
        pointers.clear();
    });

    /* ---------- tuning ---------- */

    // shifts: { d: -1 } lowers that tine a semitone. No argument resets.
    function tune(shifts = {}) {
        Object.values(tines).forEach((tine) => {
            tine.shift = shifts[tine.key] || 0;
            const name = noteName(tine.pitch + tine.shift);
            tine.label.textContent = name;
            tine.el.classList.toggle("retuned", tine.shift !== 0);
            tine.el.setAttribute("aria-label", `${name}, key ${tine.key.toUpperCase()}`);
        });
    }

    // Nine tines is the instrument; seventeen is there for anyone who wants it.
    function resize(count) {
        size = count === 17 ? 17 : 9;
        document.body.classList.toggle("wide", size === 17);
        Object.values(tines).forEach((t) => t.outer && (t.el.parentElement.hidden = size !== 17));
    }

    tune();
    loadSamples();

    return {
        tines, active, noteName, tap, tune, tick, latency, resize, wake: wakeAudio,
        get size() { return size; },
        onPress: (fn) => listeners.push(fn),
    };
})();

// Keeps a copy of the site on the device so it opens without a connection.
if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch((err) => console.warn("Offline copy unavailable:", err));
}

window.addEventListener("load", () => {
    const loader = document.querySelector(".preloader");
    setTimeout(() => {
        loader.classList.add("preloader-hidden");
        setTimeout(() => loader.remove(), 800);
    }, 2000);
});
