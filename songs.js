/*
 * The songbook.
 *
 * Notes are written at the pitch the source gives them, as NOTE:BEATS (C4 is
 * middle C, beats default to 1). They are NOT arranged for the nine tines here:
 * follow.js transposes each song and works out which tines to retune.
 *
 * `rhythm` says where the note lengths came from. "source" means the source
 * gives them; "approx" means it only lists pitches and the lengths are ours.
 *
 * `meter` is beats per bar and `pickup` the beats before the first full bar; they
 * place the bass notes and the metronome's strong beat. `key` is a natural note,
 * with an m for minor, and picks the chords the bass notes come from.
 *
 * The three film songs are copyrighted, so they stay short opening phrases.
 */
window.SONGBOOK = [
    {
        id: "one-summers-day",
        title: "One Summer’s Day",
        from: "Spirited Away",
        by: "Joe Hisaishi",
        excerpt: true,
        bpm: 78,
        meter: 4,
        pickup: 1,
        key: "C",
        rhythm: "source",
        source: { name: "MeloLe’s guitar tab", url: "https://melole.substack.com/p/tab014-one-summers-day" },
        notes: `A4:.5 B4:.5
                C5:.5 C5:.5 D5:.5 C5:.5 B4:1 E4:.5 G4:.5
                A4:.5 A4:.5 G4:.5 F4:.5 G4:1.5 G4:.5
                G4:.5 F4:.5 F4:.5 Eb4:.5 F4:1 C4:.5 F4:.5
                G4:3`,
    },
    {
        id: "promise-of-the-world",
        title: "Promise of the World",
        from: "Howl’s Moving Castle",
        by: "Yumi Kimura",
        excerpt: true,
        bpm: 104,
        meter: 3,
        pickup: 1,
        key: "F",
        rhythm: "approx",
        source: { name: "FluteNotes.ph", url: "https://www.flutenotes.ph/2015/03/the-promise-of-world-howls-moving-castle.html" },
        notes: `C4 A4:2 A4 G4 F4 A4 C5:3 A4:2
                A4 C5 Bb4 D4:2 D4 A4 G4 G4:4
                C4 A4:2 A4 G4 F4 A4 A4 C5 C5:3
                C5 Bb4 A4 D4:2 A4 G4:2 F4 F4:3`,
    },
    {
        id: "ocean-view",
        title: "A Town with an Ocean View",
        from: "Kiki’s Delivery Service",
        by: "Joe Hisaishi",
        excerpt: true,
        bpm: 100,
        meter: 4,
        pickup: 0.5,
        key: "Em",
        rhythm: "source",
        source: { name: "by ear from Violinspiration’s play-along", url: "https://violinspiration.com/sheet-music/a-town-with-an-ocean-view/" },
        notes: `B4:.5 G5:1.5 B4:.5 F#5:1.5
                B4:.5 E5:1 D5:.5 C5:.5 D5:1.5
                G4:.5 A4:.5 C5:.5 E5:.5 G5:.5 F#5:.5 D5:.5 B4:.5 A4:.5 B4:3`,
    },
    {
        id: "ode-to-joy",
        title: "Ode to Joy",
        from: "Symphony No. 9",
        by: "Ludwig van Beethoven",
        bpm: 108,
        meter: 4,
        pickup: 0,
        key: "G",
        rhythm: "approx",
        source: { name: "FluteNotes.ph", url: "https://www.flutenotes.ph/2012/07/ode-to-joy-beethoven-flute-notes_03.html" },
        notes: `B4 B4 C5 D5 D5 C5 B4 A4 G4 G4 A4 B4 B4:1.5 A4:.5 A4:2
                B4 B4 C5 D5 D5 C5 B4 A4 G4 G4 A4 B4 A4:1.5 G4:.5 G4:2
                A4 A4 B4 G4 A4 B4:.5 C5:.5 B4 G4 A4 B4:.5 C5:.5 B4 A4 G4 A4 D4:2
                B4 B4 C5 D5 D5 C5 B4 A4 G4 G4 A4 B4 A4:1.5 G4:.5 G4:2`,
    },
    {
        id: "amazing-grace",
        title: "Amazing Grace",
        from: "Hymn",
        by: "Words by John Newton",
        bpm: 84,
        meter: 3,
        pickup: 1,
        key: "F",
        rhythm: "approx",
        source: { name: "FluteNotes.ph", url: "https://www.flutenotes.ph/2013/01/amazing-grace-gospel-song-flute-notes.html" },
        notes: `C4 F4:2 A4:.5 F4:.5 A4:2 G4 F4:2 D4 C4:2
                C4 F4:2 A4:.5 F4:.5 A4:2 G4 C5:5
                A4 C5:2 C5:.5 A4:.5 G4 F4 A4 G4 F4:.5 D4:.5 C4:2
                C4 F4:2 A4:.5 F4:.5 A4:2 G4 F4:5`,
    },
    {
        id: "auld-lang-syne",
        title: "Auld Lang Syne",
        from: "New Year’s Eve",
        by: "Traditional",
        bpm: 96,
        meter: 4,
        pickup: 1,
        key: "F",
        rhythm: "approx",
        source: { name: "FluteNotes.ph", url: "https://www.flutenotes.ph/2012/12/auld-lang-syne-christmas-carol-bb.html" },
        notes: `C4 F4:1.5 E4:.5 F4 A4 G4:1.5 F4:.5 G4 A4:.5 G4:.5
                F4:1.5 F4:.5 A4 C5 D5:3
                D5 C5:1.5 A4:.5 A4 F4 G4:1.5 F4:.5 G4 A4:.5 G4:.5
                F4:1.5 D4:.5 D4 C4 F4:3`,
    },
    {
        id: "twinkle",
        title: "Twinkle Twinkle Little Star",
        from: "Nursery rhyme",
        by: "Traditional",
        bpm: 100,
        meter: 4,
        pickup: 0,
        key: "C",
        rhythm: "approx",
        source: { name: "FluteNotes.ph", url: "https://www.flutenotes.ph/2012/11/twinkle-twinkle-little-star-flute-notes.html" },
        notes: `C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2
                G4 G4 F4 F4 E4 E4 D4:2 G4 G4 F4 F4 E4 E4 D4:2
                C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2`,
    },
    {
        id: "haenschen-klein",
        title: "Hänschen klein",
        from: "German folk song",
        by: "Traditional",
        bpm: 120,
        meter: 4,
        pickup: 0,
        key: "G",
        rhythm: "source",
        source: { name: "Essen folksong collection, via music21", url: "https://github.com/cuthbertLab/music21" },
        notes: `D5 B4 B4:2 C5 A4 A4:2 G4 A4 B4 C5 D5 D5 D5:2
                D5 B4 B4:2 C5 A4 A4:2 G4 B4 D5 D5 G4:3`,
    },
];
