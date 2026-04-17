const { getPlayType, beats, getTopCard } = require('./gameLogic');

const isSingle = (cards) => cards && cards.length === 1;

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

// ---- PASS RATE ----
// Returns a pass probability that scales with hand size.
// Bots with few cards left are desperate to get out and almost never pass.
// Bots with a full hand early in the game are more relaxed about passing.
function getPassRate(handSize) {
    if (handSize <= 3) return 0.05;   // Nearly never pass — finishing is everything
    if (handSize <= 6) return 0.15;   // Rarely pass
    if (handSize <= 9) return 0.25;   // Moderate — same as before
    return 0.35;                       // Early game, more willing to hold back
}

// ---- LEADING STRATEGY ----
// When a bot wins a set and leads, it doesn't always play the cheapest card.
// Three modes, chosen randomly each time:
//   60% — play the lowest single/pair (conservative, same as old behavior)
//   25% — play a mid-hand combo (feels human and unpredictable)
//   15% — dump the longest available sequence (sheds cards fast)
//
// This makes bots feel like real players who mix up their leading style.
function chooseLeadingPlay(allValid) {
    // Separate play types for targeted selection
    const sequences = allValid.filter(p => getPlayType(p) === 'sequence');
    const nonBombs = allValid.filter(p => {
        const t = getPlayType(p);
        return t !== 'four-of-a-kind' && t !== 'three-consecutive-pairs';
    });

    const roll = Math.random();

    // 15% — dump the longest sequence if one exists
    if (roll < 0.15 && sequences.length > 0) {
        sequences.sort((a, b) => b.length - a.length);
        return sequences[0];
    }

    // 25% — play a random mid-hand combo (not the lowest, not the highest)
    if (roll < 0.40 && nonBombs.length > 1) {
        // Sort by top card value
        nonBombs.sort((a, b) => {
            const topA = a.reduce((best, c) => c.value > best.value ? c : best);
            const topB = b.reduce((best, c) => c.value > best.value ? c : best);
            return topA.value - topB.value;
        });
        // Pick randomly from the middle third of the sorted list
        const lo = Math.floor(nonBombs.length * 0.33);
        const hi = Math.floor(nonBombs.length * 0.66);
        const midRange = nonBombs.slice(lo, hi + 1);
        if (midRange.length > 0) {
            return midRange[Math.floor(Math.random() * midRange.length)];
        }
    }

    // 60% fallback (also catches the cases above if no suitable play was found) —
    // play the lowest-value play, tiebreaking toward more cards (old behavior)
    const pool = nonBombs.length > 0 ? nonBombs : allValid;
    pool.sort((a, b) => {
        const topA = a.reduce((best, c) => c.value > best.value ? c : best);
        const topB = b.reduce((best, c) => c.value > best.value ? c : best);
        if (topA.value !== topB.value) return topA.value - topB.value;
        return b.length - a.length;
    });
    return pool[0];
}

// ---- BOT DECISION ----
// The main function called each time it's a bot's turn. Takes the bot's
// current hand and whatever is on the table, and returns either an array
// of cards to play or null to pass.
//
// Decision order:
//   1. Dynamic pass rate scaled to hand size (skipped if leading)
//   2. Generate all valid plays
//   3. Separate bombs from normal plays
//   4. Apply bomb suppression — consecutive pairs held back 50% of the time,
//      four-of-a-kind held back unless hand is small (≤5 cards), and even
//      then only played 50% of the time
//   5. Filter out plays that break protected combos (pairs, triples, sequences)
//   6. If leading: use varied leading strategy (lowest / mid-range / long sequence)
//      If following: pick the lowest-value play, tiebreaking toward more cards
function getBotPlay(hand, currentPlay) {
    const isLeading = currentPlay === null;

    // Step 1 — dynamic pass rate based on how many cards the bot has left
    if (!isLeading && Math.random() < getPassRate(hand.length)) return null;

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

    // Step 6 — leading vs. following strategy
    if (isLeading) {
        // Mix up the leading style so bots feel less robotic
        return chooseLeadingPlay(pool);
    }

    // Following: pick the lowest-value play, tiebreaking toward more cards
    pool.sort((a, b) => {
        const topA = a.reduce((best, c) => c.value > best.value ? c : best);
        const topB = b.reduce((best, c) => c.value > best.value ? c : best);
        if (topA.value !== topB.value) return topA.value - topB.value;
        return b.length - a.length;
    });

    return pool[0];
}

// ---- SUGGESTION DECISION ----
// The main function called each time it's the player's turn in an assisted practice match.
// Takes the player's current hand and whatever is on the table, and returns a play as well
// as a reason why the player should make that play. This function may also be used for bots
// to make a "perfect" bot
function calculateBestMove(hand, currentPlay) {
    const allValid = getAllValidPlays(hand, currentPlay);

    // If no valid plays, return immediately 
    // (Prevents trying to sort/filter an empty array)
    if (!allValid || allValid.length === 0) {
        return { 
            play: null, 
            reason: "You can't beat the current play. Better to pass and wait for the next opening." 
        };
    }

    // WIN CONDITION: If playing a valid move finishes your hand, DO IT.
    // This prevents the "Conservative" logic from holding back when you can win.
    const winningPlay = allValid.find(p => p.length === hand.length);
    if (winningPlay) {
        return {
            play: winningPlay,
            reason: "This is your last set of cards! Play it now to win the game! 🏆"
        };
    }

    const isLeading = currentPlay === null;
    const protectedValues = getProtectedValues(hand);

    // 1. LEADING STRATEGY (When it's your turn to start)
    if (isLeading) {
        // Priority 1: Dump long sequences first to get rid of cards fast
        const sequences = allValid.filter(p => getPlayType(p) === 'sequence');
        if (sequences.length > 0) {
            sequences.sort((a, b) => b.length - a.length);
            return { 
                play: sequences[0], 
                reason: `Opening with your longest sequence (${sequences[0].length} cards) is a great way to thin out your hand quickly.` 
            };
        }

        // Priority 2: Play groups (Triples/Pairs). 
        const groups = allValid.filter(p => ['triple', 'pair'].includes(getPlayType(p)));
        if (groups.length > 0) {
            groups.sort((a, b) => {
                const valA = getTopCard(a).value;
                const valB = getTopCard(b).value;
                if (valA !== valB) return valA - valB; // Primary sort: lowest value
                return b.length - a.length; // Secondary sort: LARGEST group (3 cards > 2 cards)
            });

            return { 
                play: groups[0], 
                reason: `Starting with your ${getPlayType(groups[0])} is efficient and keeps your hand organized.` 
            };
        }

        // Priority 3: Play the lowest "unprotected" single
        const safeSingles = allValid.filter(p => isSingle(p) && !protectedValues.has(p[0].value));
        if (safeSingles.length > 0) {
            safeSingles.sort((a, b) => a[0].value - b[0].value);
            return { 
                play: safeSingles[0], 
                reason: "Starting with a low single lets you feel out what high cards your opponents are holding." 
            };
        }

        // Fallback
        return { play: allValid[0], reason: "This is your lowest available move to start the round." };
    }

    // 2. FOLLOWING STRATEGY (Beating someone else)
    
    // --- HELPER: Does this play leave a "lonely" card of the same rank behind? ---
    const leavesOrphan = (play, currentHand) => {
        const type = getPlayType(play);
        if (type === 'sequence' || type === 'bomb') return false; // Don't apply to complex sets
        
        const rank = play[0].rank;
        const totalOfRankInHand = currentHand.filter(c => c.rank === rank).length;
        
        // If I play 2 cards (pair) but I have 3 of that rank in hand, I'm orphaning one 3.
        return totalOfRankInHand > play.length;
    };

    // -- BOMB LOGIC: Check if we should blow up a 2 --
    const typeOnTable = currentPlay ? getPlayType(currentPlay) : null;
    const cardOnTable = currentPlay ? getTopCard(currentPlay) : null;

    if (typeOnTable === 'single' && cardOnTable && cardOnTable.rank === '2') {
        const bombs = allValid.filter(p => isBomb(p));
        if (bombs.length > 0) {
            bombs.sort((a, b) => getTopCard(a).value - getTopCard(b).value);
            return {
                play: bombs[0],
                reason: "BOMBS AWAY! 💣 Using a bomb to take out a 2 wins you the lead."
            };
        }
    }

    // Separate 2s
    const twoPlays = allValid.filter(p => p.some(c => c.rank === '2'));
    const nonTwoPlays = allValid.filter(p => p.every(c => c.rank !== '2'));

    // Priority 1: Use a play that DOES NOT orphan a card and isn't a 2
    const bestFollows = nonTwoPlays.filter(p => !leavesOrphan(p, hand));
    
    if (bestFollows.length > 0) {
        bestFollows.sort((a, b) => getTopCard(a).value - getTopCard(b).value);
        return { 
            play: bestFollows[0], 
            reason: `This is your most efficient move to beat the table without breaking up your sets.` 
        };
    }

    // Priority 2: If we HAVE to break a combo (orphan a card) to stay in, pick the lowest
    if (nonTwoPlays.length > 0) {
        nonTwoPlays.sort((a, b) => getTopCard(a).value - getTopCard(b).value);
        return { 
            play: nonTwoPlays[0], 
            reason: "This breaks up one of your potential sets, but it's the only way to beat the current play without using a 2." 
        };
    }

    // Priority 3: Using a 2 (The Hammer)
    if (twoPlays.length > 0) {
        const currentTop = currentPlay ? getTopCard(currentPlay) : null;
        // Only use 2 if the table is high (A or 2) or we are almost out of cards
        if (currentTop && (currentTop.rank === 'A' || currentTop.rank === '2' || hand.length < 5)) {
            twoPlays.sort((a, b) => getTopCard(a).value - getTopCard(b).value);
            return { 
                play: twoPlays[0], 
                reason: "Using a 2 here is a strong move to seize control of the game." 
            };
        }
    }

    return { play: null, reason: "Passing is the best strategic move here to keep your hand strong." };
}

module.exports = { getBotPlay, getRandomBotName, calculateBestMove };