'use strict';

/**
 * Normalize a typed answer or an answer key for comparison.
 *  - lowercase + strip accents
 *  - "&" becomes "and"
 *  - punctuation / spaces / apostrophes are removed
 * Examples: "Sol's RNG" -> "solsrng", "Guts & Blackpowder" -> "gutsandblackpowder"
 */
function normalize(input) {
  return String(input ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['\u2019`\u00b4]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

/** Optimal string alignment (Damerau-Levenshtein) distance, capped for speed. */
function editDistance(a, b, max = 3) {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  const rows = la + 1;
  const cols = lb + 1;
  let prevPrev = new Array(cols);
  let prev = new Array(cols);
  let cur = new Array(cols);
  for (let j = 0; j < cols; j++) prev[j] = j;
  for (let i = 1; i < rows; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prevPrev[j - 2] + cost);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    [prevPrev, prev, cur] = [prev, cur, prevPrev];
  }
  return prev[lb];
}

/** How many typos to forgive for a key of this length. */
function toleranceFor(key) {
  if (key.length <= 3) return 0;
  if (key.length <= 5) return 1;
  if (key.length <= 10) return 2;
  return 3;
}

module.exports = { normalize, editDistance, toleranceFor };
