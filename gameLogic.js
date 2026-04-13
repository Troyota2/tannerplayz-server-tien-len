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

function findFirstPlayer(players) {
  return players.find(player =>
    player.hand.some(card => card.rank === '3' && card.suit === "spades")
  );
}

function initializeGameState(playerNames) {
  const players = playerNames.map((name, i) => createPlayer(i, name));
  dealCards(players, createDeck());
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

function isThreeConsecutivePairs(cards) {
  if (cards.length !== 6) return false;
  const sorted = [...cards].sort((a, b) => a.value - b.value);
  for (let i = 0; i < sorted.length; i += 2)
    if (sorted[i].rank !== sorted[i + 1].rank) return false;
  const pairRanks = [sorted[0].rank, sorted[2].rank, sorted[4].rank];
  for (let i = 1; i < pairRanks.length; i++) {
    const rankDiff = RANKS.indexOf(pairRanks[i]) - RANKS.indexOf(pairRanks[i - 1]);
    if (rankDiff !== 1) return false;
  }
  return true;
}

function isBomb(cards) { return isFourOfAKind(cards) || isThreeConsecutivePairs(cards); }

function getPlayType(cards) {
  if (isSingle(cards)) return "single";
  if (isPair(cards)) return "pair";
  if (isTriple(cards)) return "triple";
  if (isSequence(cards)) return "sequence";
  if (isFourOfAKind(cards)) return "four-of-a-kind";
  if (isThreeConsecutivePairs(cards)) return "three-consecutive-pairs";
  return null;
}

function getTopCard(cards) {
  return cards.reduce((best, card) => card.value > best.value ? card : best);
}

function beats(newPlay, currentPlay) {
  const newType = getPlayType(newPlay);
  const currentType = getPlayType(currentPlay);
  if(newType === null) return false;
  if(isBomb(newPlay) && !isBomb(currentPlay)) return true;
  if(isBomb(currentPlay) && !isBomb(newPlay)) return false;
  if(newType !== currentType) return false;
  if(newType === "sequence" && newPlay.length !== currentPlay.length) return false;
  return getTopCard(newPlay).value > getTopCard(currentPlay).value;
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