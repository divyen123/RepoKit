import { levelBy, MAX_ROWS } from '../../core/growth/estimate.js';
import { fullNumber } from '../../core/growth/words.js';

const SIDE = 60, SMALLEST = 4, MOST = 5; // pixels for a million rows, for the smallest mark, and sheets in a pile
const sideOf = (rows) => Math.max(SMALLEST, SIDE * Math.sqrt(rows / MAX_ROWS));

/**
 * One table on graph paper, true to size: a million rows fill the sheet and each small square holds 10,000 of them.
 * The filled part is what the query reads. A table that is read many times lies there as a pile.
 */
export default function Sheet({ part }) {
  const { rows, read, table } = part, times = read / rows, side = sideOf(rows), isWhole = times > 0.99, pile = Math.min(MOST, Math.round(times) - 1);
  return (
    <span className="rk-sheet" data-piled={pile > 0 || undefined} role="img" aria-label={`${table}: ${times > 1.5 ? `all ${fullNumber(rows)} rows, ${fullNumber(times)} times` : `${fullNumber(read)} of ${fullNumber(rows)} rows`}`}>
      <span className="rk-sheet-table" style={{ width: side, height: side }} data-level={levelBy('read', read)}>
        {Array.from({ length: Math.max(0, pile) }, (_, i) => <i key={i} style={{ translate: `${(pile - i) * 3}px ${(i - pile) * 3}px` }} />)}
        <b style={isWhole ? undefined : { width: Math.min(side, sideOf(read)), height: Math.min(side, sideOf(read)) }} />
      </span>
    </span>
  );
}
