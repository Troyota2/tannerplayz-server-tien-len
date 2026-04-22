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
  const user = players.find(p => p.id === assistedPlayerId);
  const userHand = [];

  // Helper: Pull specific card
  const removeCard = (rank, suit) => {
    const i = deck.findIndex(c => c.rank === rank && c.suit === suit);
    return i === -1 ? null : deck.splice(i, 1)[0];
  };

  // Helper: Pull any card matching a condition
  const pickAny = (fn) => {
    const candidates = deck.filter(fn);
    if (!candidates.length) return null;
    const card = candidates[Math.floor(Math.random() * candidates.length)];
    deck.splice(deck.indexOf(card), 1);
    return card;
  };

  // 1. GUARANTEE 3 OF SPADES + AN OPENING COMBO
  // Randomly choose: 50% chance for a 3rd/4th card of rank '3', 50% for a sequence starting with 3
  const openerChoice = Math.random() > 0.5 ? 'triple' : 'sequence';
  userHand.push(removeCard('3', 'spades'));

  if (openerChoice === 'triple') {
    // Give the player a 3-of-a-kind or 4-of-a-kind with that 3
    const otherThrees = deck.filter(c => c.rank === '3');
    const countToTake = Math.random() > 0.5 ? 2 : 3; // Triple or Quad
    for (let i = 0; i < countToTake; i++) {
      if (otherThrees[i]) userHand.push(removeCard('3', otherThrees[i].suit));
    }
  } else {
    // Give the player a sequence starting with the 3 (e.g., 3-4-5-6)
    const seqLen = 4 + Math.floor(Math.random() * 3); // 4 to 6 cards long
    for (let i = 1; i < seqLen; i++) {
      const card = pickAny(c => c.rank === RANKS[i]);
      if (card) userHand.push(card);
    }
  }

  // 2. GUARANTEE CONTROL CARDS (Two 2s)
  // This ensures the player can stop any bot attempt to take the lead.
  for (let i = 0; i < 2; i++) {
    const two = pickAny(c => c.rank === '2');
    if (two) userHand.push(two);
  }

  // 3. FILL REST OF PLAYER HAND WITH HIGH VALUE
  // We prioritize ranks J through Ace for the remaining slots.
  while (userHand.length < 13) {
    const card = pickAny(c => ['A', 'K', 'Q', 'J', '10'].includes(c.rank)) || deck.pop();
    if (card) userHand.push(card);
  }

  user.hand = sortHand(userHand.filter(Boolean));

  // 4. DEAL TO BOTS WITH AGGRESSIVE BOMB PREVENTION
  // Instead of a "do-while" shuffle which can fail, we deal cards 
  // while checking rank counts to ensure no bot gets a 4-of-a-kind.
  const shuffledRemaining = shuffleDeck([...deck]);
  
  for (let i = 0; i < players.length; i++) {
    if (players[i].id === assistedPlayerId) continue;
    
    const botHand = [];
    const rankCounts = {};

    for (let j = shuffledRemaining.length - 1; j >= 0; j--) {
      if (botHand.length >= 13) break;
      
      const card = shuffledRemaining[j];
      const count = rankCounts[card.rank] || 0;

      // Rule: No rank can have 3+ cards in a bot hand (Impossible to form bomb)
      if (count < 2) {
        botHand.push(shuffledRemaining.splice(j, 1)[0]);
        rankCounts[card.rank] = count + 1;
      }
    }
    
    // Fill remaining (if any) if the rank check was too strict
    while(botHand.length < 13) {
      botHand.push(shuffledRemaining.pop());
    }
    
    players[i].hand = sortHand(botHand);
  }
}

function findFirstPlayer(players) {
  return players.find(player =>
    player.hand.some(card => card.rank === '3' && card.suit === "spades")
  );
}

function initializeGameState(roomPlayers, isPractice = false, assistedPlayerId = 0) {
  const playerArray = roomPlayers.map(p => createPlayer(p.id, p.name));
  
  if (isPractice) {
    dealAssistedCards(playerArray, createDeck(), assistedPlayerId);
  } else {
    dealCards(playerArray, createDeck());
  }

  const firstPlayer = findFirstPlayer(playerArray);
  const otherIds = playerArray.map(p => p.id).filter(id => id !== firstPlayer.id);
  for (let i = otherIds.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [otherIds[i], otherIds[j]] = [otherIds[j], otherIds[i]];
  }
  const turnOrder = [firstPlayer.id, ...otherIds];

  // Store players as an object keyed by ID instead of an array
  const playersById = {};
  for (const p of playerArray) playersById[p.id] = p;

  return {
    players: playersById,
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
  if (!cards || cards.length === 0) return null;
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

// Helper to get players as array from the object
function getPlayersArray(game) {
  return Object.values(game.players);
}

function nextPlayer(game) {
  do {
    game.currentPlayerIndex = (game.currentPlayerIndex + 1) % 4;
  } while (game.players[game.turnOrder[game.currentPlayerIndex]].passed);
}

function checkGameWinner(game) {
  return getPlayersArray(game).find(player => player.hand.length === 0) || null;
}

function getSetWinner(game) {
  const notPassed = getPlayersArray(game).find(player => !player.passed);
  if (notPassed) return notPassed;
  return game.players[game.turnOrder[game.lastPlayerIndex]];
}

function resetSet(game, winner) {
  getPlayersArray(game).forEach(player => player.passed = false);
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
  const type = getPlayType(cards);
  const isOpeningMove = game.currentPlay === null && Object.values(game.players).every(p => p.hand.length === 13);
  
  // --- 1. COMBO STRUCTURE CHECKS ---
  if (type === null) {
    // Check for sequence of 2
    if (cards.length === 2) {
      const diff = Math.abs(RANKS.indexOf(cards[0].rank) - RANKS.indexOf(cards[1].rank));
      if (diff === 1) return "Sequences must be at least 3 cards";
    }
    // Check for sequence including a 2
    if (cards.length >= 3 && cards.some(c => c.rank === '2')) {
      return "Sequences cannot include 2's";
    }
    return "Must be a legal play (See Legal Plays for details)";
  }

  // --- 2. FORCING THE 3 OF SPADES ---
  if (isOpeningMove) {
    const has3Spades = cards.some(c => c.rank === '3' && c.suit === 'spades');
    if (!has3Spades) return "The first play must include the 3 of Spades";
  }

  // --- 3. MATCHING & BOMB LOGIC (Using beats) ---
  if (game.currentPlay !== null) {
    const currentIsBomb = isBomb(game.currentPlay);
    const currentIs2 = (isSingle(game.currentPlay) || isPair(game.currentPlay) || isTriple(game.currentPlay)) && game.currentPlay[0].rank === '2';

    if (!beats(cards, game.currentPlay)) {
      // If they tried to play a bomb but it failed
      if (isBomb(cards)) {
        if (!currentIs2 && !currentIsBomb) {
          return "Bombs can only be played on 2's or weaker bombs";
        }
        return "That bomb isn't strong enough for this play";
      }

      // If they tried to play a normal combo that doesn't match/beat
      const currentType = getPlayType(game.currentPlay);
      if (type !== currentType) {
        if (currentType === 'sequence') return `Must be a sequence of ${game.currentPlay.length}`;
        return `Must play a ${currentType} to match the table`;
      }
      
      return "Your cards aren't high enough";
    }
  }

  return null; // Valid play!
}

module.exports = { initializeGameState, playTurn, getPlayType, beats, isBomb, isSingle, validatePlay, getTopCard };