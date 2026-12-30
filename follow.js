/*
 * The follow-along: reads a song, arranges it for the nine tines, and scrolls it
 * up the tab sheet while you play. It only talks to the instrument through
 * window.Kalimba.
 */
(() => {
    const $ = (id) => document.getElementById(id);
    const { tines, noteName, tap, tune, onPress } = window.Kalimba;
    const byPitch = Object.values(tines).sort((a, b) => a.pitch - b.pitch);
    const column = {}; // key -> 0..8 from the left
    document.querySelectorAll(".main-keys").forEach((el, i) => (column[el.dataset.key] = i));

    /* ---------- reading tabs ---------- */

    const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    const DEGREE = "CDEFGAB";

    // Songbook format: "C5:1.5 Eb4". Returns [{ pitches, beats }].
    function readSongbook(text) {
        return text.trim().split(/\s+/).map((token) => {
            const [, letter, accidental, octave, beats] = token.match(/^([A-G])([#b]?)(\d)(?::([\d.]+))?$/);
            const bend = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
            return { pitches: [12 * (+octave + 1) + STEP[letter] + bend], beats: +(beats || 1) };
        });
    }

    // Tabs as people post them: letters or 1-7, higher octaves marked with
    // ' ° * ^ or a trailing 2/3, lower ones with . , _ or (low), and chords in
    // brackets. Also accepts real octave numbers such as C4 or A5.
    function readPasted(text) {
        const clean = text
            .replace(/[♯＃]/g, "#").replace(/[♭]/g, "b").replace(/[’‘′`´]/g, "'").replace(/[º˚]/g, "°")
            .replace(/\(\s*l[o0]w\s*\)/gi, ",").replace(/\(\s*high\s*\)/gi, "'");
        const scientific = /[A-G][#b]?[4-7]/.test(clean);
        const note = /([A-G]|[1-7])([#b]?)([2-7]?)(['°*^]*)([.,_]*)/y;
        const events = [];
        const skipped = [];

        const readNote = (str, at) => {
            note.lastIndex = at;
            const m = note.exec(str);
            if (!m) return null;
            let [all, name, accidental, digit, up, down] = m;
            const isNumber = /\d/.test(name);
            // "11 55" is four numbers, not a number with an octave.
            if (isNumber && digit) {
                all = name + accidental;
                digit = up = down = "";
            }
            const octave = digit ? (scientific ? +digit : 3 + +digit) : 4;
            const letter = isNumber ? DEGREE[name - 1] : name;
            const pitch = 12 * (octave + 1 + up.length - down.length) + STEP[letter]
                + (accidental === "#" ? 1 : accidental === "b" ? -1 : 0);
            return { pitch, end: at + all.length };
        };

        clean.split(/\n/).forEach((line) => {
            const before = events.length;
            for (const word of line.match(/[([][^)\]]*[)\]]|[^\s()[\]]+/g) || []) {
                const chord = /^[([]/.test(word);
                const body = chord ? word.slice(1, -1).replace(/\s+/g, "") : word.replace(/^[-|/]+|[-|/]+$/g, "");
                if (!body) continue;
                const pitches = [];
                let at = 0;
                while (at < body.length) {
                    const found = readNote(body, at);
                    if (!found) break;
                    pitches.push(found.pitch);
                    at = found.end;
                    while (/[-|/]/.test(body[at] || "")) at++;
                }
                // Not a note all the way through, so it's a lyric or a heading.
                if (at < body.length) skipped.push(word);
                else if (chord) events.push({ pitches: [...new Set(pitches)], beats: 1 });
                else pitches.forEach((p) => events.push({ pitches: [p], beats: 1 }));
            }
            if (events.length > before) events[events.length - 1].beats = 2;
        });
        return { events, skipped };
    }

    /* ---------- arranging for nine tines ---------- */

    const MAX_SHIFT = 2; // semitones a tine may be retuned

    // Match ascending pitches to ascending tines. Skipping a pitch costs far
    // more than retuning, so a song keeps its notes wherever it can.
    function assign(pitches, weight) {
        const memo = new Map();
        const best = (p, t) => {
            if (p === pitches.length) return { cost: 0, picks: [] };
            const id = p * 100 + t;
            if (memo.has(id)) return memo.get(id);
            const rest = best(p + 1, t);
            let result = { cost: rest.cost + 100 * weight.get(pitches[p]), picks: rest.picks };
            for (let i = t; i < byPitch.length; i++) {
                const shift = pitches[p] - byPitch[i].pitch;
                if (Math.abs(shift) > MAX_SHIFT) continue;
                const next = best(p + 1, i + 1);
                const cost = next.cost + Math.abs(shift);
                if (cost < result.cost) result = { cost, picks: [[pitches[p], byPitch[i].key, shift], ...next.picks] };
            }
            memo.set(id, result);
            return result;
        };
        return best(0, 0);
    }

    function arrange(events) {
        const weight = new Map();
        events.forEach((e) => e.pitches.forEach((p) => weight.set(p, (weight.get(p) || 0) + 1)));
        const pitches = [...weight.keys()].sort((a, b) => a - b);

        let choice = null;
        for (let move = -48; move <= 48; move++) {
            const moved = new Map([...weight].map(([p, n]) => [p + move, n]));
            const found = assign(pitches.map((p) => p + move), moved);
            const cost = found.cost + Math.abs(move) / 1000;
            if (!choice || cost < choice.cost) choice = { cost, move, picks: found.picks };
        }

        const keyFor = new Map(choice.picks.map(([pitch, key]) => [pitch, key]));
        const shifts = {};
        choice.picks.forEach(([, key, shift]) => shift && (shifts[key] = shift));

        // Whatever still has no tine borrows the same note in another octave,
        // or failing that the closest pitch on the board.
        const tuned = byPitch.map((t) => ({ key: t.key, pitch: t.pitch + (shifts[t.key] || 0) }));
        let borrowed = 0;
        const fit = (pitch) => {
            if (keyFor.has(pitch)) return keyFor.get(pitch);
            borrowed++;
            const near = (list) => list.sort((a, b) => Math.abs(a.pitch - pitch) - Math.abs(b.pitch - pitch))[0];
            return (near(tuned.filter((t) => (t.pitch - pitch) % 12 === 0)) || near([...tuned])).key;
        };

        return {
            shifts,
            steps: events.map((e) => ({ keys: [...new Set(e.pitches.map((p) => fit(p + choice.move)))], beats: e.beats })),
            borrowed,
        };
    }

    /* ---------- songs the player pasted ---------- */

    const STORE = "webchimes.tabs";
    let ownSongs = [];
    try {
        ownSongs = JSON.parse(localStorage.getItem(STORE)) || [];
    } catch (err) { /* private mode or damaged data: start empty */ }

    function saveOwn() {
        try {
            localStorage.setItem(STORE, JSON.stringify(ownSongs));
            return true;
        } catch (err) {
            return false;
        }
    }

    const allSongs = () => [...window.SONGBOOK, ...ownSongs];

    /* ---------- playing along ---------- */

    const ROW = 40; // px between the closest notes on the sheet
    const SPEEDS = [1, 0.75, 0.5];
    let song = null;
    let steps = [];
    let at = 0;
    let waiting = new Set();
    let slips = 0;
    let slippedHere = false;
    let listening = false;
    let timer = 0;
    let speed = 0;

    function open(next) {
        stopListening();
        song = next;
        const events = song.pasted ? readPasted(song.pasted).events : readSongbook(song.notes);
        const plan = arrange(events);
        steps = plan.steps;
        tune(plan.shifts);

        const shortest = Math.min(...steps.map((s) => s.beats));
        let y = 0;
        $("lane").replaceChildren(...steps.map((step) => {
            step.y = y;
            y += ROW * Math.sqrt(step.beats / shortest);
            step.el = document.createElement("li");
            step.el.style.top = `${step.y}px`;
            step.el.append(...step.keys.map((key) => {
                const chip = document.createElement("span");
                chip.className = "chip";
                chip.dataset.key = key;
                chip.style.setProperty("--col", column[key]);
                chip.textContent = noteName(tines[key].pitch + tines[key].shift);
                const cap = document.createElement("kbd");
                cap.textContent = key.toUpperCase();
                chip.append(cap);
                return chip;
            }));
            return step.el;
        }));

        $("song-title").textContent = song.title;
        $("song-notes").replaceChildren(...describe(plan));
        $("sheet").hidden = $("player").hidden = false;
        document.body.classList.add("following");
        $("songbook").close();
        restart();
    }

    function describe(plan) {
        const bits = [];
        const retuned = Object.keys(plan.shifts).map((key) =>
            `${noteName(tines[key].pitch)} to ${noteName(tines[key].pitch + plan.shifts[key])}`);
        if (song.excerpt) bits.push("Opening phrase");
        if (retuned.length) bits.push(retuned.length > 3 ? `Retuned ${retuned.length} tines` : `Retuned ${retuned.join(", ")}`);
        if (plan.borrowed) bits.push(`${plan.borrowed} ${plan.borrowed === 1 ? "note" : "notes"} moved to fit`);
        if (song.rhythm === "approx") bits.push("Rhythm approximate");
        const nodes = [bits.join(" · ")];
        if (song.source) {
            const link = document.createElement("a");
            link.href = song.source.url;
            link.target = "_blank";
            link.rel = "noopener";
            link.textContent = song.source.name;
            nodes.push(bits.length ? " · Notes: " : "Notes: ", link);
        }
        return nodes;
    }

    function restart() {
        at = slips = 0;
        steps.forEach((s) => s.el.classList.remove("done"));
        $("result").hidden = true;
        show();
    }

    function show() {
        const step = steps[at];
        waiting = new Set(step ? step.keys : []);
        slippedHere = false;
        steps.forEach((s, i) => s.el.classList.toggle("now", i === at));
        $("lane").style.transform = `translateY(${-(step || steps[steps.length - 1]).y}px)`;
        Object.values(tines).forEach((t) => t.el.classList.toggle("next", waiting.has(t.key) && !listening));
        $("progress").textContent = `${Math.min(at + 1, steps.length)} / ${steps.length}`;
    }

    function advance() {
        steps[at].el.classList.add("done");
        at++;
        show();
    }

    onPress((key, by) => {
        if (!song || listening || by !== "player" || at >= steps.length) return;
        if (!waiting.has(key)) {
            // One slip per note, however many wrong tines it takes.
            if (!steps[at].keys.includes(key) && !slippedHere) {
                slips++;
                slippedHere = true;
            }
            return;
        }
        waiting.delete(key);
        tines[key].el.classList.remove("next");
        if (waiting.size) return;
        advance();
        if (at === steps.length) finish();
    });

    function finish() {
        const clean = steps.length - slips;
        $("result-text").textContent = slips
            ? `${clean} of ${steps.length} notes first try.`
            : `All ${steps.length} notes first try.`;
        $("result").hidden = false;
    }

    /* ---------- listening ---------- */

    function listen() {
        listening = true;
        restart();
        setMode();
        const tick = () => {
            if (at >= steps.length) {
                stopListening();
                restart();
                return;
            }
            const step = steps[at];
            step.keys.forEach((key) => tap(key, "demo"));
            timer = setTimeout(() => {
                advance();
                tick();
            }, (step.beats * 60000) / (song.bpm || 90) / SPEEDS[speed]);
        };
        timer = setTimeout(tick, 400);
    }

    function stopListening() {
        clearTimeout(timer);
        listening = false;
        setMode();
    }

    function setMode() {
        $("listen").textContent = listening ? "Stop" : "Hear it";
        $("listen").setAttribute("aria-pressed", listening);
    }

    function close() {
        stopListening();
        song = null;
        tune();
        Object.values(tines).forEach((t) => t.el.classList.remove("next"));
        $("sheet").hidden = $("player").hidden = true;
        document.body.classList.remove("following");
    }

    function surprise() {
        const others = allSongs().filter((s) => s !== song);
        open(others[Math.floor(Math.random() * others.length)]);
    }

    /* ---------- songbook ---------- */

    function drawList() {
        $("song-list").replaceChildren(...allSongs().map((entry) => {
            const row = document.createElement("li");
            const pick = document.createElement("button");
            const title = document.createElement("span");
            const from = document.createElement("small");
            pick.type = "button";
            pick.className = "song";
            title.textContent = entry.title;
            from.textContent = entry.pasted ? "Your tab" : entry.from;
            pick.append(title, from);
            pick.addEventListener("click", () => open(entry));
            row.append(pick);
            if (entry.pasted) {
                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "remove";
                remove.textContent = "Remove";
                remove.setAttribute("aria-label", `Remove ${entry.title}`);
                remove.addEventListener("click", () => {
                    ownSongs = ownSongs.filter((s) => s !== entry);
                    saveOwn();
                    if (song === entry) close();
                    drawList();
                });
                row.append(remove);
            }
            return row;
        }));
    }

    function openSongbook() {
        stopListening();
        drawList();
        $("songbook").showModal();
    }

    function checkPaste() {
        const text = $("paste").value;
        const { events, skipped } = readPasted(text);
        const count = `${events.length} ${events.length === 1 ? "note" : "notes"} found`;
        $("paste-status").textContent = !text.trim() ? ""
            : !events.length ? "No notes found. Use letters (C D E) or numbers (1 2 3)."
            : skipped.length ? `${count}. Skipped ${skipped.length} words that aren’t notes.`
            : `${count}.`;
        return events;
    }

    $("paste").addEventListener("input", checkPaste);
    $("paste-form").addEventListener("submit", (e) => {
        e.preventDefault();
        if (!checkPaste().length) {
            if (!$("paste").value.trim()) $("paste-status").textContent = "Paste a tab first.";
            $("paste").focus();
            return;
        }
        const entry = { title: $("paste-title").value.trim() || "Untitled tab", pasted: $("paste").value, bpm: 100 };
        ownSongs.push(entry);
        const saved = saveOwn();
        e.target.reset();
        $("paste-status").textContent = "";
        open(entry);
        if (!saved) $("song-notes").append(" · Couldn’t save this tab, so it will be gone after a reload");
    });

    $("open-songbook").addEventListener("click", openSongbook);
    $("change-song").addEventListener("click", openSongbook);
    $("close-songbook").addEventListener("click", () => $("songbook").close());
    $("songbook").addEventListener("click", (e) => e.target === $("songbook") && $("songbook").close());
    $("surprise").addEventListener("click", surprise);
    $("next-song").addEventListener("click", surprise);
    $("again").addEventListener("click", restart);
    $("restart").addEventListener("click", () => {
        stopListening();
        restart();
    });
    $("listen").addEventListener("click", () => {
        if (!listening) return listen();
        stopListening();
        restart();
    });
    $("speed").addEventListener("click", () => {
        speed = (speed + 1) % SPEEDS.length;
        $("speed").textContent = `Speed ${SPEEDS[speed]}×`;
    });
    $("stop").addEventListener("click", close);
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && song && !$("songbook").open) close();
    });
    document.addEventListener("visibilitychange", () => {
        if (document.hidden && listening) {
            stopListening();
            restart();
        }
    });
})();
