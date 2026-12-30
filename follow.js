/*
 * The follow-along: reads a song, arranges it for the nine tines, and scrolls it
 * up the tab sheet while you play. It only talks to the instrument through
 * window.Kalimba.
 */
(() => {
    const $ = (id) => document.getElementById(id);
    const { tines, active, noteName, tap, tune, onPress, resize } = window.Kalimba;
    const pitchOf = (key) => tines[key].pitch + tines[key].shift;
    const columnOf = (key) => active().findIndex((t) => t.key === key);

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

    /* ---------- arranging for the tines ---------- */

    const MAX_SHIFT = 2; // semitones a tine may be retuned

    // Match ascending pitches to ascending tines. Skipping a pitch costs far
    // more than retuning, so a song keeps its notes wherever it can.
    function assign(pitches, weight, byPitch) {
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

    // `room` asks for a higher setting, leaving the low tines free for bass.
    function arrange(events, room) {
        const byPitch = active().sort((a, b) => a.pitch - b.pitch);
        const weight = new Map();
        events.forEach((e) => e.pitches.forEach((p) => weight.set(p, (weight.get(p) || 0) + 1)));
        const pitches = [...weight.keys()].sort((a, b) => a - b);

        const mean = pitches.reduce((sum, p) => sum + p, 0) / pitches.length;

        let choice = null;
        for (let move = -48; move <= 48; move++) {
            const moved = new Map([...weight].map(([p, n]) => [p + move, n]));
            const found = assign(pitches.map((p) => p + move), moved, byPitch);
            const low = room ? Math.max(0, 74 - (mean + move)) / 4 : 0;
            const cost = found.cost + low + Math.abs(move) / 1000;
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
            move: choice.move,
            steps: events.map((e) => ({ keys: [...new Set(e.pitches.map((p) => fit(p + choice.move)))], beats: e.beats })),
            borrowed,
        };
    }

    /* ---------- bass notes for the second thumb ---------- */

    // Chords a simple accompaniment uses, as [semitones above the key note,
    // third, how readily to choose it]. The fifth is always 7.
    const CHORDS = {
        major: [[0, 4, 0.35], [7, 4, 0.25], [5, 4, 0.2], [9, 3, -0.1], [2, 3, -0.1]],
        minor: [[0, 3, 0.35], [7, 3, 0.15], [5, 3, 0.15], [8, 4, 0.1], [3, 4, 0.1], [10, 4, 0.1]],
    };

    // On each strong beat, pick the chord that best fits the melody up to the
    // next one and add a low tine from it, preferring the chord's root and the
    // opposite side of the board, so each thumb gets one.
    function addBass(steps, { meter = 4, pickup = 0, key }, move) {
        if (steps.some((s) => s.keys.length > 1)) return 0; // already has chords
        const middle = (active().length - 1) / 2;
        const strong = meter === 4 ? 2 : meter;
        let time = 0;
        const melody = steps.map((s) => {
            const note = { at: time, beats: s.beats, key: s.keys[0], pitch: pitchOf(s.keys[0]) };
            time += s.beats;
            return note;
        });
        // Without a stated key, assume major on the last note, where most tunes end.
        const home = key ? STEP[key[0]] + move : melody[melody.length - 1].pitch;
        const chords = CHORDS[key && key.endsWith("m") ? "minor" : "major"];

        let added = 0;
        let previous = null;
        melody.forEach((m, i) => {
            const beat = m.at - pickup;
            if (beat < 0 || beat % strong) return;
            const span = melody.filter((n) => n.at >= m.at && n.at < m.at + strong);
            const edge = !added || i === melody.length - 1;
            const side = Math.sign(columnOf(m.key) - middle);
            let best = { score: 0 };
            for (const [step, third, liking] of chords) {
                const above = (pitch) => (((pitch - home - step) % 12) + 12) % 12;
                const fits = (pitch) => [0, third, 7].includes(above(pitch));
                if (!fits(m.pitch)) continue;
                let sum = 0;
                let weight = 0;
                span.forEach((n) => {
                    sum += n.beats * (fits(n.pitch) ? 1 : -1);
                    weight += n.beats;
                });
                const chord = sum / weight + liking + (edge && step === 0 ? 0.6 : 0);
                for (const tine of active()) {
                    const pitch = pitchOf(tine.key);
                    if (pitch > m.pitch - 3 || !fits(pitch)) continue;
                    const place = { 0: 0.6, 7: 0.1 }[above(pitch)] ?? 0.2;
                    const other = Math.sign(columnOf(tine.key) - middle) !== side ? 0.2 : 0;
                    const leap = previous === null ? 0 : Math.abs(pitch - previous) * 0.02;
                    const score = chord + place + other - leap - (pitch - 63) * 0.02;
                    if (score > best.score) best = { score, key: tine.key, pitch };
                }
            }
            if (!best.key) return;
            steps[i].keys.push(best.key);
            previous = best.pitch;
            added++;
        });
        return added;
    }

    /* ---------- songs the player pasted ---------- */

    // Private mode or damaged data just means starting from the default.
    function load(name, fallback) {
        try {
            return JSON.parse(localStorage.getItem(`webchimes.${name}`)) || fallback;
        } catch (err) {
            return fallback;
        }
    }

    function save(name, value) {
        try {
            localStorage.setItem(`webchimes.${name}`, JSON.stringify(value));
            return true;
        } catch (err) {
            return false;
        }
    }

    let ownSongs = load("tabs", []);
    const options = load("options", { bass: false, wide: false });
    const best = load("best", {});
    const saveOwn = () => save("tabs", ownSongs);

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
    let mode = "wait"; // wait for the player, listen, or timed
    let timer = 0;
    let speed = 0;

    const beatMs = () => 60000 / (song.bpm || 90) / SPEEDS[speed];

    function open(next) {
        halt();
        song = next;
        document.dispatchEvent(new Event("follow:open"));
        resize(song.size || (options.wide ? 17 : 9));

        let plan;
        if (song.steps) {
            // A recorded tune already says which tines to play.
            plan = { shifts: {}, borrowed: 0, steps: song.steps.map((s) => ({ keys: [...s.keys], beats: s.beats })) };
        } else {
            const events = song.pasted ? readPasted(song.pasted).events : readSongbook(song.notes);
            plan = arrange(events, options.bass && options.wide);
        }
        steps = plan.steps;
        tune(plan.shifts);
        plan.bass = options.bass && !song.steps ? addBass(steps, song, plan.move) : 0;

        $("lane").replaceChildren(...steps.map((step) => {
            step.el = document.createElement("li");
            step.chips = step.keys.map((key) => {
                const chip = document.createElement("span");
                chip.className = "chip";
                chip.dataset.key = key;
                chip.style.setProperty("--col", columnOf(key));
                chip.textContent = noteName(pitchOf(key));
                const cap = document.createElement("kbd");
                cap.textContent = key.toUpperCase();
                chip.append(cap);
                return chip;
            });
            step.el.append(...step.chips);
            return step.el;
        }));

        $("song-title").textContent = song.title;
        $("song-notes").replaceChildren(...describe(plan));
        $("sheet").hidden = $("player").hidden = false;
        document.body.classList.add("following");
        $("songbook").close();
        restart();
    }

    // Timed play needs even spacing; otherwise long gaps are squeezed so more
    // of the song fits on the sheet.
    function layout() {
        const shortest = Math.max(0.25, Math.min(...steps.map((s) => s.beats)));
        const perBeat = Math.min(110, Math.max(60, ROW / shortest));
        let y = 0;
        let time = 0;
        steps.forEach((step) => {
            step.y = y;
            step.at = time;
            step.el.style.top = `${y}px`;
            time += step.beats;
            y += mode === "timed" ? step.beats * perBeat : ROW * Math.sqrt(Math.max(1, step.beats / shortest));
        });
        return { perBeat, total: time };
    }

    function describe(plan) {
        const bits = [];
        const retuned = Object.keys(plan.shifts).map((key) =>
            `${noteName(tines[key].pitch)} to ${noteName(tines[key].pitch + plan.shifts[key])}`);
        if (song.excerpt) bits.push("Opening phrase");
        if (retuned.length) bits.push(retuned.length > 3 ? `Retuned ${retuned.length} tines` : `Retuned ${retuned.join(", ")}`);
        if (plan.borrowed) bits.push(`${plan.borrowed} ${plan.borrowed === 1 ? "note" : "notes"} moved to fit`);
        if (plan.bass) bits.push("Bass notes added automatically");
        if (song.rhythm === "approx") bits.push("Rhythm approximate");
        if (song.pasted) bits.push("One beat per note");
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
        steps.forEach((s) => {
            s.el.classList.remove("done");
            s.chips.forEach((c) => c.classList.remove("hit", "missed"));
        });
        $("result").hidden = true;
        layout();
        show();
    }

    function show() {
        const step = steps[at];
        waiting = new Set(step ? step.keys : []);
        slippedHere = false;
        steps.forEach((s, i) => s.el.classList.toggle("now", i === at));
        if (mode !== "timed") $("lane").style.transform = `translateY(${-(step || steps[steps.length - 1]).y}px)`;
        Object.values(tines).forEach((t) => t.el.classList.toggle("next", waiting.has(t.key) && mode !== "listen"));
        $("progress").textContent = `${Math.min(at + 1, steps.length)} / ${steps.length}`;
    }

    function advance() {
        steps[at].el.classList.add("done");
        at++;
        show();
    }

    onPress((key, by) => {
        if (!song || by !== "player") return;
        if (mode === "timed") return judge(key);
        if (mode === "listen" || at >= steps.length) return;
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
        if (at === steps.length) {
            const clean = steps.length - slips;
            againIsTimed = false;
            finish(slips ? `${clean} of ${steps.length} notes first try.` : `All ${steps.length} notes first try.`);
        }
    });

    function finish(text, detail = "") {
        $("result-text").textContent = text;
        $("result-detail").textContent = detail;
        $("result").hidden = false;
    }

    // Stop whatever is running on its own, leaving the player in charge.
    function halt() {
        clearTimeout(timer);
        cancelAnimationFrame(timer);
        mode = "wait";
        $("lane").classList.remove("rolling");
        setButtons();
    }

    function setButtons() {
        [["listen", "listen", "Hear it"], ["timed", "timed", "Keep time"]].forEach(([id, when, label]) => {
            $(id).textContent = mode === when ? "Stop" : label;
            $(id).setAttribute("aria-pressed", mode === when);
        });
    }

    /* ---------- listening ---------- */

    function listen() {
        halt();
        mode = "listen";
        restart();
        setButtons();
        const tick = () => {
            if (at >= steps.length) {
                halt();
                restart();
                return;
            }
            const step = steps[at];
            step.keys.forEach((key) => tap(key, "demo"));
            timer = setTimeout(() => {
                advance();
                tick();
            }, step.beats * beatMs());
        };
        timer = setTimeout(tick, 400);
    }

    /* ---------- keeping time ---------- */

    const REACH = 260; // ms either side of a note that still counts
    const TIGHT = 80; // ms either side that counts as on the beat
    let run = null;
    let againIsTimed = false;

    function keepTime() {
        halt();
        mode = "timed";
        restart();
        setButtons();
        $("lane").classList.add("rolling");
        window.Kalimba.wake();

        const { perBeat, total } = layout();
        const meter = song.meter || 4;
        const pickup = song.pickup || 0;
        const ms = beatMs();
        // Count in up to the pickup, adding a bar if that leaves too little warning.
        const countIn = meter - pickup < 3 ? 2 * meter - pickup : meter - pickup;
        const notes = steps.flatMap((step) => step.keys.map((key, i) => ({
            key, step, chip: step.chips[i], due: step.at * ms, off: null, passed: false,
        })));
        run = { start: performance.now() + 300 + countIn * ms, notes, extra: 0 };
        let clicked = -countIn;

        const frame = () => {
            const now = performance.now() - run.start;
            // Ticks are queued slightly ahead so the audio clock keeps them even.
            while (clicked * ms - now < 120 && clicked < total) {
                const inBar = (((clicked - pickup) % meter) + meter) % meter;
                window.Kalimba.tick((clicked * ms - now) / 1000, inBar === 0);
                clicked++;
            }
            const lag = window.Kalimba.latency() * 1000;
            $("lane").style.transform = `translateY(${-((now - lag) / ms) * perBeat}px)`;
            if (now < -ms / 2) $("progress").textContent = "Get ready";

            notes.forEach((n) => {
                if (n.passed || now - lag - n.due < REACH) return;
                n.passed = true;
                if (n.off === null) n.chip.classList.add("missed");
            });
            const upcoming = steps.findIndex((s) => s.at * ms > now - lag - TIGHT);
            const next = upcoming < 0 ? steps.length : upcoming;
            if (next !== at) {
                at = next;
                show();
            }
            if (now - lag > notes[notes.length - 1].due + REACH + 300) return score();
            timer = requestAnimationFrame(frame);
        };
        timer = requestAnimationFrame(frame);
    }

    function judge(key) {
        const now = performance.now() - run.start - window.Kalimba.latency() * 1000;
        if (now < -REACH) return; // warming up during the count-in
        let match = null;
        run.notes.forEach((n) => {
            const off = now - n.due;
            if (n.key !== key || n.off !== null || Math.abs(off) > REACH) return;
            if (!match || Math.abs(off) < Math.abs(now - match.due)) match = n;
        });
        if (!match) {
            run.extra++;
            return;
        }
        match.off = now - match.due;
        match.chip.classList.add("hit");
        $("progress").textContent = Math.abs(match.off) <= TIGHT ? "On the beat" : match.off < 0 ? "Early" : "Late";
    }

    function score() {
        const { notes, extra } = run;
        const hits = notes.filter((n) => n.off !== null);
        const tight = hits.filter((n) => Math.abs(n.off) <= TIGHT);
        // Full marks on the beat, falling to half at the edge of reach. Extra
        // plucks cost a little, so mashing every tine doesn't pay.
        const points = hits.reduce((sum, n) => sum + 1 - 0.5 * Math.max(0, (Math.abs(n.off) - TIGHT) / (REACH - TIGHT)), 0);
        const percent = Math.round((100 * Math.max(0, points - extra * 0.25)) / notes.length);
        const lean = hits.reduce((sum, n) => sum + n.off, 0) / (hits.length || 1);

        const detail = [`${hits.length} of ${notes.length} notes played, ${tight.length} on the beat.`];
        if (extra) detail.push(`${extra} extra ${extra === 1 ? "pluck" : "plucks"}.`);
        if (hits.length > 3 && Math.abs(lean) > 35) detail.push(`You lean ${lean < 0 ? "early" : "late"}.`);

        // Each setup is its own challenge, so each keeps its own best.
        if (song.id) {
            const id = [song.id, window.Kalimba.size, options.bass ? "bass" : "", SPEEDS[speed]].join("/");
            if (best[id] !== undefined) detail.push(percent > best[id] ? "A new best." : `Your best is ${best[id]}%.`);
            if (!(best[id] >= percent)) {
                best[id] = percent;
                save("best", best);
            }
        }
        halt();
        at = steps.length;
        Object.values(tines).forEach((t) => t.el.classList.remove("next"));
        $("progress").textContent = "";
        againIsTimed = true;
        finish(`${percent}%`, detail.join(" "));
    }

    function close() {
        halt();
        song = null;
        tune();
        useSavedSize();
        Object.values(tines).forEach((t) => t.el.classList.remove("next"));
        $("sheet").hidden = $("player").hidden = true;
        document.body.classList.remove("following");
        document.dispatchEvent(new Event("follow:close"));
    }

    function useSavedSize() {
        resize(options.wide ? 17 : 9);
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
        halt();
        if (song) restart();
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
    $("again").addEventListener("click", () => {
        if (againIsTimed) keepTime();
        else restart();
    });
    $("restart").addEventListener("click", () => {
        if (mode === "timed") return keepTime();
        halt();
        restart();
    });
    [["listen", listen], ["timed", keepTime]].forEach(([id, start]) => {
        $(id).addEventListener("click", () => {
            if (mode !== id) return start();
            halt();
            restart();
        });
    });
    $("speed").addEventListener("click", () => {
        speed = (speed + 1) % SPEEDS.length;
        $("speed").textContent = `${SPEEDS[speed]}×`;
        $("speed").setAttribute("aria-label", `Speed ${SPEEDS[speed]}×`);
        if (mode === "timed") keepTime();
    });
    $("stop").addEventListener("click", close);

    // Both options are off unless someone turns them on.
    [["use-bass", "bass"], ["use-17", "wide"]].forEach(([id, name]) => {
        $(id).checked = options[name];
        $(id).addEventListener("change", () => {
            options[name] = $(id).checked;
            save("options", options);
            if (!song) return useSavedSize();
            open(song);
            $("songbook").showModal();
        });
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && song && !$("songbook").open) close();
    });
    document.addEventListener("visibilitychange", () => {
        if (document.hidden && mode !== "wait") {
            halt();
            restart();
        }
    });

    useSavedSize();
    window.Follow = { open, useSavedSize };
})();
