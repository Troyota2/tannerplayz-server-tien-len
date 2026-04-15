const { getPlayType, beats } = require('./gameLogic');

// ---- BOT NAMES ----
// Add more names to this array anytime — one is picked at random when a bot is created.
// Duplicate names are avoided when multiple bots are in the same game.
const BOT_NAMES = [
    "AcePlayer",
    "CardMaster",
    "LuckyDraw",
    "QuickThinker",
    "SilentDealer",
    "SharpMind",
    "BlueAce",
    "CrimsonKing",
    "GoldenHand",
    "SwiftPlay",
    "MindfulMove",
    "ShadowPlayer",
    "CalmStrategist",
    "NextMove",
    "TrueAce",
    "HighCard",
    "SmartShuffle",
    "CardSense",
    "EvenPlay",
    "NorthStar",
    "RiverStone",
    "ClearMind",
    "BrightMove",
    "SteadyHand",
    "GameFlow",
    "PixelAce",
    "NovaPlayer",
    "EchoMind",
    "LunarPlay",
    "OrbitHand",
    "ZenDealer",
    "CloudNine",
    "SilverStack",
    "NeonStrategy",
    "VertexPlay",
    "CorePlayer",
    "DeltaMove",
];

function getRandomBotName(usedNames = []) {
    const lowerUsed = usedNames.map(n => n.toLowerCase());
    const available = BOT_NAMES.filter(n =>
        !lowerUsed.includes(n.toLowerCase())
    );
    const pool = available.length > 0 ? available : BOT_NAMES;
    return pool[Math.floor(Math.random() * pool.length)];
}

// ---- COMBO DETECTION ----
// Scans the bot's hand and returns a Set of card values that belong to a
// pair, triple, or sequence. The bot uses this to avoid playing singles
// that would break up a stronger combo it could play later.
function getProtectedValues(hand) {
    const protected_ = new Set();
    const RANKS = ['3','4','5','6','7','8','9','10','J','Q','K','A'];

    // Group cards by rank so we can spot pairs and triples easily
    const byRank = {};
    for (const card of hand) {
        if (!byRank[card.rank]) byRank[card.rank] = [];
        byRank[card.rank].push(card);
    }

    // Any rank with 2+ copies gets all its cards protected (pairs, triples, four-of-a-kind)
    for (const rank in byRank) {
        if (byRank[rank].length >= 2) {
            for (const card of byRank[rank]) protected_.add(card.value);
        }
    }

    // Protect three consecutive pairs bomb cards
    const pairRanks = Object.keys(byRank)
        .filter(r => byRank[r].length >= 2 && r !== '2')
        .map(r => ({ rank: r, rankIdx: RANKS.indexOf(r) }))
        .filter(r => r.rankIdx !== -1)
        .sort((a, b) => a.rankIdx - b.rankIdx);

    for (let i = 0; i < pairRanks.length - 2; i++) {
        if (
            pairRanks[i + 1].rankIdx === pairRanks[i].rankIdx + 1 &&
            pairRanks[i + 2].rankIdx === pairRanks[i].rankIdx + 2
        ) {
            for (const r of [pairRanks[i].rank, pairRanks[i + 1].rank, pairRanks[i + 2].rank]) {
                for (const card of byRank[r]) protected_.add(card.value);
            }
        }
    }

    // Find cards that are part of a run of 3+ consecutive ranks (no 2s)
    const rankIndices = hand
        .filter(c => c.rank !== '2')
        .map(c => ({ value: c.value, rankIdx: RANKS.indexOf(c.rank) }))
        .filter(c => c.rankIdx !== -1);

    const uniqueRankIdxs = [...new Set(rankIndices.map(c => c.rankIdx))].sort((a, b) => a - b);

    for (let i = 0; i < uniqueRankIdxs.length; i++) {
        let runLength = 1;
        while (
            i + runLength < uniqueRankIdxs.length &&
            uniqueRankIdxs[i + runLength] === uniqueRankIdxs[i] + runLength
        ) runLength++;

        if (runLength >= 3) {
            for (let j = i; j < i + runLength; j++) {
                const ri = uniqueRankIdxs[j];
                for (const c of rankIndices) {
                    if (c.rankIdx === ri) protected_.add(c.value);
                }
            }
        }
    }

    return protected_;
}

// ---- PLAY GENERATION ----
// Builds every possible legal combination from the bot's hand, then filters
// down to only the ones that beat the current play on the table. If the bot
// is leading (nothing on the table), all legal combos are returned.
function getAllValidPlays(hand, currentPlay) {
    const plays = [];
    const RANKS = ['3','4','5','6','7','8','9','10','J','Q','K','A'];

    // Group cards by rank for pair/triple/four-of-a-kind generation
    const byRank = {};
    for (const card of hand) {
        if (!byRank[card.rank]) byRank[card.rank] = [];
        byRank[card.rank].push(card);
    }

    // Singles
    for (const card of hand) {
        plays.push([card]);
    }

    // Pairs, triples, and four-of-a-kind from same-rank groups
    for (const rank in byRank) {
        const cards = byRank[rank];
        if (cards.length >= 2) plays.push([cards[0], cards[1]]);
        if (cards.length >= 3) plays.push([cards[0], cards[1], cards[2]]);
        if (cards.length >= 4) plays.push([cards[0], cards[1], cards[2], cards[3]]);
    }

    // Sequences — find runs of 3+ consecutive ranks (no 2s), one card per rank
    const nonTwoCards = hand.filter(c => c.rank !== '2');
    const uniqueByRank = {};
    for (const card of nonTwoCards) {
        // Keep only the lowest-suit card per rank for sequence building
        if (!uniqueByRank[card.rank]) uniqueByRank[card.rank] = card;
    }

    const seqRankIdxs = Object.keys(uniqueByRank)
        .map(r => RANKS.indexOf(r))
        .filter(i => i !== -1)
        .sort((a, b) => a - b);

    for (let start = 0; start < seqRankIdxs.length; start++) {
        let run = [seqRankIdxs[start]];
        for (let next = start + 1; next < seqRankIdxs.length; next++) {
            if (seqRankIdxs[next] === run[run.length - 1] + 1) {
                run.push(seqRankIdxs[next]);
                if (run.length >= 3) {
                    plays.push(run.map(ri => uniqueByRank[RANKS[ri]]));
                }
            } else break;
        }
    }

    // Three consecutive pairs — find 3+ consecutive ranks that each have a pair
    const pairRankIdxs = Object.keys(byRank)
        .filter(r => byRank[r].length >= 2 && r !== '2')
        .map(r => RANKS.indexOf(r))
        .filter(i => i !== -1)
        .sort((a, b) => a - b);

    for (let start = 0; start < pairRankIdxs.length - 2; start++) {
        if (
            pairRankIdxs[start + 1] === pairRankIdxs[start] + 1 &&
            pairRankIdxs[start + 2] === pairRankIdxs[start] + 2
        ) {
            const r0 = RANKS[pairRankIdxs[start]];
            const r1 = RANKS[pairRankIdxs[start + 1]];
            const r2 = RANKS[pairRankIdxs[start + 2]];
            plays.push([
                byRank[r0][0], byRank[r0][1],
                byRank[r1][0], byRank[r1][1],
                byRank[r2][0], byRank[r2][1],
            ]);
        }
    }

    // Filter to only plays that are legal and beat what's currently on the table
    return plays.filter(play => {
        if (getPlayType(play) === null) return false;
        if (currentPlay === null) return true;
        return beats(play, currentPlay);
    });
}

// ---- BOT DECISION ----
// The main function called each time it's a bot's turn. Takes the bot's
// current hand and whatever is on the table, and returns either an array
// of cards to play or null to pass.
//
// Decision order:
//   1. 25% random pass (skipped if leading — you can't pass when leading)
//   2. Generate all valid plays
//   3. Separate bombs from normal plays
//   4. Apply bomb suppression — consecutive pairs held back 50% of the time,
//      four-of-a-kind held back unless hand is small (≤5 cards), and even
//      then only played 50% of the time
//   5. Filter out plays that break protected combos (pairs, triples, sequences)
//   6. Pick the lowest-value play, tiebreaking toward more cards
function getBotPlay(hand, currentPlay) {
    const isLeading = currentPlay === null;

    // Step 1 — random pass (bots hold back sometimes, like real players do)
    if (!isLeading && Math.random() < 0.25) return null;

    // Step 2 — find everything that beats the current play
    const allValid = getAllValidPlays(hand, currentPlay);
    if (allValid.length === 0) return null;

    // Step 3 — split into bombs and normal plays
    const bombs = allValid.filter(p => {
        const t = getPlayType(p);
        return t === 'four-of-a-kind' || t === 'three-consecutive-pairs';
    });
    const normal = allValid.filter(p => {
        const t = getPlayType(p);
        return t !== 'four-of-a-kind' && t !== 'three-consecutive-pairs';
    });

    // Step 4 — bomb suppression
    let candidates = allValid;
    if (bombs.length > 0 && normal.length > 0) {
        const usableBombs = [];

        for (const b of bombs) {
            const type = getPlayType(b);
            if (type === 'three-consecutive-pairs') {
                // Consecutive pairs: play more freely, just 50% suppression
                if (Math.random() >= 0.5) usableBombs.push(b);
            } else if (type === 'four-of-a-kind') {
                // Four of a kind: only consider when hand is almost empty
                if (hand.length <= 5 && Math.random() >= 0.5) usableBombs.push(b);
            }
        }

        candidates = [...normal, ...usableBombs];
        // Fallback: if suppression removed everything somehow, use normal plays
        if (candidates.length === 0) candidates = normal;
    }

    // Step 5 — avoid breaking up pairs, triples, and sequences when playing singles
    const protected_ = getProtectedValues(hand);
    const safePlays = candidates.filter(play =>
        getPlayType(play) !== 'single' || play.every(card => !protected_.has(card.value))
    );
    const pool = safePlays.length > 0 ? safePlays : candidates;

    // Step 6 — lowest top card wins, more cards breaks the tie
    pool.sort((a, b) => {
        const topA = a.reduce((best, c) => c.value > best.value ? c : best);
        const topB = b.reduce((best, c) => c.value > best.value ? c : best);
        if (topA.value !== topB.value) return topA.value - topB.value;
        return b.length - a.length;
    });

    return pool[0];
}

module.exports = { getBotPlay, getRandomBotName };