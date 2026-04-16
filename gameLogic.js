const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const SUITS = ["spades", "clubs", "diamonds", "hearts"];

function createCard(rank, suit) {
  const rankIndex = RANKS.indexOf(rank);
  const suitIndex = SUITS.indexOf(suit);
  return { rank, suit, value: (rankIndex * 4) + suitIndex };
}

function createDeck() {
  const deck = [];
  for(const rank of RANKS)
    for(const suit of SUITS)
      deck.push(createCard(rank, suit));
  return deck;
}

function shuffleDeck(deck) {
  const newDeck = [...deck];
  for(let i = newDeck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [newDeck[i], newDeck[j]] = [newDeck[j], newDeck[i]];
  }
  return newDeck;
}

function createPlayer(id, name) {
  return { id, name, hand: [], passed: false };
}

function sortHand(hand) {
  return [...hand].sort((a, b) => a.value - b.value);
}

function dealCards(players, deck) {
  const newDeck = shuffleDeck(deck);
  for(let i = 0; i < newDeck.length; i++)
    players[i % 4].hand.push(newDeck[i]);
  players.forEach(player => player.hand = sortHand(player.hand));
  return players;
}

function dealAssistedCards(players, deck, assistedPlayerId) {
  const user = players[assistedPlayerId];

  const removeCard = (rank, suit) => {
    const i = deck.findIndex(c => c.rank === rank && c.suit === suit);
    if (i === -1) return null;
    return deck.splice(i, 1)[0];
  };

  const pickAny = (fn) => {
    const candidates = deck.filter(fn);
    if (!candidates.length) return null;
    const card = candidates[Math.floor(Math.random() * candidates.length)];
    deck.splice(deck.indexOf(card), 1);
    return card;
  };

  const userHand = [];

  // -----------------------------
  // 1. GUARANTEE 3♠ (start rule)
  // -----------------------------
  userHand.push(removeCard('3', 'spades'));

  // -----------------------------
  // 2. GUARANTEE 1 STRAIGHT (5–7 cards)
  // -----------------------------
  const straightLength = 6;
  const startIndex = Math.floor(Math.random() * (RANKS.length - straightLength - 1));

  const straight = [];
  for (let i = 0; i < straightLength; i++) {
    const rank = RANKS[startIndex + i];
    const card = pickAny(c => c.rank === rank && c.rank !== '2'); // avoid 2s in straights
    if (card) straight.push(card);
  }
  userHand.push(...straight);

  // -----------------------------
  // 3. GUARANTEE 1–2 HIGH CARDS
  // -----------------------------
  const highCards = ['A', 'K', 'Q'];
  for (let i = 0; i < 2; i++) {
    const card =
      pickAny(c => highCards.includes(c.rank)) ||
      pickAny(c => true);
    if (card) userHand.push(card);
  }

  // -----------------------------
  // 4. AVOID GIVING USER TOO MANY LOW CARDS
  // -----------------------------
  while (userHand.length < 13) {
    const card =
      pickAny(c => c.rank !== '2') ||
      deck.pop();

    if (card) userHand.push(card);
  }

  user.hand = sortHand(userHand.filter(Boolean));

  // =====================================================
  // 5. DEAL TO BOTS — HARD RULE: NO BOMBS ALLOWED
  // =====================================================

  const isBombCandidate = (cards) => {
    if (cards.length !== 4) return false;
    return cards.every(c => c.rank === cards[0].rank);
  };

  const hasBombInHand = (hand) => {
    for (let i = 0; i < hand.length; i++) {
      for (let j = i + 1; j < hand.length; j++) {
        for (let k = j + 1; k < hand.length; k++) {
          for (let l = k + 1; l < hand.length; l++) {
            const combo = [hand[i], hand[j], hand[k], hand[l]];
            if (isBombCandidate(combo)) return true;
          }
        }
      }
    }
    return false;
  };

  for (let i = 1; i < players.length; i++) {
    let hand;
    let attempts = 0;

    do {
      // Reshuffle remaining deck into hand
      const tempDeck = shuffleDeck([...deck]);
      hand = tempDeck.splice(0, 13);

      attempts++;
      if (attempts > 20) break; // Safety escape
    } while (hasBombInHand(hand));

    players[i].hand = sortHand(hand);
  }
}

function findFirstPlayer(players) {
  return players.find(player =>
    player.hand.some(card => card.rank === '3' && card.suit === "spades")
  );
}

function initializeGameState(playerNames, assistMode = false, assistedPlayerId = 0) {
  const players = playerNames.map((name, i) => createPlayer(i, name));
  if (assistMode) {
    dealAssistedCards(players, createDeck(), assistedPlayerId);
  } else {
    dealCards(players, createDeck());
  }
  const firstPlayer = findFirstPlayer(players);

  // Build a shuffled turn order, but always start with the player holding 3♠
  const otherIds = players.map(p => p.id).filter(id => id !== firstPlayer.id);
  for (let i = otherIds.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [otherIds[i], otherIds[j]] = [otherIds[j], otherIds[i]];
  }
  const turnOrder = [firstPlayer.id, ...otherIds];

  return {
    players,
    turnOrder,
    currentPlayerIndex: 0,
    lastPlayerIndex: 0,
    currentPlay: null,
    lastPlays: {},
    lastSetWinnerId: null,
    activePlayerCount: 4,
    gameOver: false,
    winner: null
  };
}

function isSingle(cards) { return cards.length === 1; }
function isPair(cards) { return cards.length === 2 && cards[0].rank === cards[1].rank; }
function isTriple(cards) { return cards.length === 3 && cards.every(c => c.rank === cards[0].rank); }

function isSequence(cards) {
  if (cards.length < 3) return false;
  if (cards.some(c => c.rank === '2')) return false;
  const sorted = [...cards].sort((a, b) => a.value - b.value);
  for (let i = 1; i < sorted.length; i++) {
    const rankDiff = RANKS.indexOf(sorted[i].rank) - RANKS.indexOf(sorted[i-1].rank);
    if (rankDiff !== 1) return false;
  }
  return true;
}

function isFourOfAKind(cards) { return cards.length === 4 && cards.every(c => c.rank === cards[0].rank); }

function isConsecutivePairs(cards) {
  if (cards.length < 6 || cards.length % 2 !== 0) return false;
  const sorted = [...cards].sort((a, b) => a.value - b.value);
  for (let i = 0; i < sorted.length; i += 2)
    if (sorted[i].rank !== sorted[i + 1].rank) return false;
  const pairRanks = [];
  for (let i = 0; i < sorted.length; i += 2) pairRanks.push(sorted[i].rank);
  for (let i = 1; i < pairRanks.length; i++) {
    if (RANKS.indexOf(pairRanks[i]) - RANKS.indexOf(pairRanks[i - 1]) !== 1) return false;
  }
  return true;
}

function isThreeConsecutivePairs(cards) {
  return cards.length === 6 && isConsecutivePairs(cards);
}

function isFourPlusConsecutivePairs(cards) {
  return cards.length >= 8 && isConsecutivePairs(cards);
}

function isBomb(cards) {
  return isFourOfAKind(cards) || isThreeConsecutivePairs(cards) || isFourPlusConsecutivePairs(cards);
}

function getBombTier(cards) {
  if (isFourPlusConsecutivePairs(cards)) return 3;
  if (isFourOfAKind(cards)) return 2;
  if (isThreeConsecutivePairs(cards)) return 1;
  return 0;
}

function getPlayType(cards) {
  if (isSingle(cards)) return "single";
  if (isPair(cards)) return "pair";
  if (isTriple(cards)) return "triple";
  if (isSequence(cards)) return "sequence";
  if (isFourOfAKind(cards)) return "four-of-a-kind";
  if (isThreeConsecutivePairs(cards)) return "three-consecutive-pairs";
  if (isFourPlusConsecutivePairs(cards)) return "four-plus-consecutive-pairs";
  return null;
}

function getTopCard(cards) {
  return cards.reduce((best, card) => card.value > best.value ? card : best);
}

function beats(newPlay, currentPlay) {
  const newType = getPlayType(newPlay);
  const currentType = getPlayType(currentPlay);
  if (newType === null) return false;

  const newIsBomb = isBomb(newPlay);
  const currentIsBomb = isBomb(currentPlay);

  // Non-bomb vs non-bomb
  if (!newIsBomb && !currentIsBomb) {
    if (newType !== currentType) return false;
    if (newType === "sequence" && newPlay.length !== currentPlay.length) return false;
    return getTopCard(newPlay).value > getTopCard(currentPlay).value;
  }

  // Non-bomb cannot beat a bomb
  if (!newIsBomb && currentIsBomb) return false;

  // Bomb vs non-bomb: only valid bomb targets
  if (newIsBomb && !currentIsBomb) {
    const tier = getBombTier(newPlay);
    const currentIsSingle2 = isSingle(currentPlay) && currentPlay[0].rank === '2';
    const currentIsPair2 = isPair(currentPlay) && currentPlay[0].rank === '2';
    const currentIsTriple2 = isTriple(currentPlay) && currentPlay[0].rank === '2';

    if (tier === 1) return currentIsSingle2;                          // 3 consec pairs beats single 2
    if (tier === 2) return currentIsSingle2 || currentIsPair2;        // 4-of-a-kind beats single/pair 2
    if (tier === 3) return currentIsSingle2 || currentIsPair2 || currentIsTriple2; // 4+ consec beats single/pair/triple 2
    return false;
  }

  // Bomb vs bomb: higher tier wins; same tier = higher top card wins
  if (newIsBomb && currentIsBomb) {
    const newTier = getBombTier(newPlay);
    const currentTier = getBombTier(currentPlay);
    if (newTier !== currentTier) return newTier > currentTier;
    // Same tier: compare top card (also compare length for 4+ consec pairs — longer wins)
    if (newTier === 3 && newPlay.length !== currentPlay.length) return newPlay.length > currentPlay.length;
    return getTopCard(newPlay).value > getTopCard(currentPlay).value;
  }

  return false;
}

function nextPlayer(game) {
  do {
    game.currentPlayerIndex = (game.currentPlayerIndex + 1) % 4;
  } while (game.players[game.turnOrder[game.currentPlayerIndex]].passed);
}

function checkGameWinner(game) {
  return game.players.find(player => player.hand.length === 0) || null;
}

function getSetWinner(game) {
  const notPassed = game.players.find(player => !player.passed);
  if (notPassed) return notPassed;
  return game.players[game.turnOrder[game.lastPlayerIndex]];
}

function resetSet(game, winner) {
  game.players.forEach(player => player.passed = false);
  game.currentPlayerIndex = game.turnOrder.indexOf(winner.id);
  game.currentPlay = null;
  game.activePlayerCount = 4;
}

function playTurn(game, cards) {
  const currentPlayer = game.players[game.turnOrder[game.currentPlayerIndex]];
  if(cards === null) {
    currentPlayer.passed = true;
    game.activePlayerCount--;
    if(game.activePlayerCount === 1) {
      const setWinner = getSetWinner(game);
      game.lastSetWinnerId = setWinner.id;
      resetSet(game, setWinner);
    } else {
      nextPlayer(game);
    }
    return true;
  }
  if(getPlayType(cards) === null) return false;
  if(game.currentPlay !== null && !beats(cards, game.currentPlay)) return false;
  const playedValues = cards.map(card => card.value);
  currentPlayer.hand = currentPlayer.hand.filter(card => !playedValues.includes(card.value));
  game.currentPlay = cards;
  game.lastPlayerIndex = game.currentPlayerIndex;
  game.lastPlays[currentPlayer.id] = cards;
  const gameWinner = checkGameWinner(game);
  if(gameWinner) {
    game.gameOver = true;
    game.winner = gameWinner;
    game.lastSetWinnerId = gameWinner.id;
    return true;
  }
  nextPlayer(game);
  return true;
}

function validatePlay(game, cards) {
  if(getPlayType(cards) === null) return "Not a valid combination";
  if(game.currentPlay !== null && !beats(cards, game.currentPlay)) return "Play does not beat current play";
  return null;
}

module.exports = { initializeGameState, playTurn, getPlayType, beats, isBomb, validatePlay };