// Blocked anywhere in a name, even inside other words or split by _ and -.
const BLOCK_ANYWHERE = [
  'fuck','shit','bitch','asshole','nigger','nigga','faggot','cunt','pussy'
];

// Blocked only as their own word ("Dick", "dick_99", "BigDick"),
// so normal names like "Dickens", "Grapefruit" and "Skyscraper" still work.
const BLOCK_WHOLE_WORD = ['dick','rape','kys'];

module.exports = { BLOCK_ANYWHERE, BLOCK_WHOLE_WORD };
