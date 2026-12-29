import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { joinScans, packScreens, reportText } from '../src/core/page/devices.js';
import { scanPage } from '../src/page/overflow.js';

const item = (kind, selector, more = {}) => ({ kind, selector, id: '7', name: 'Prices', by: 30, box: { x: 10, y: 20, width: 400, height: 50 }, ...more });

describe('what does not fit on several screens', () => {
  it('counts the same part once and names the screens', () => {
    const items = joinScans([{ id: 'phone', label: 'Phone', found: [item('tap', 'a.x', { by: 4, box: { x: 0, y: 0, width: 18, height: 18 } }), item('past', 'table')] }, { id: 'tablet', label: 'Tablet', found: [item('past', 'table', { by: 5 })] }]);
    assert.deepEqual(items.map(({ kind, screens }) => [kind, screens.map(({ id }) => id).join()]), [['past', 'phone,tablet'], ['tap', 'phone']]);
    assert.match(reportText(items, 'http://localhost'), /^http:\/\/localhost\nSticks out of the page\n- Prices\. It is 30px too wide, so the page scrolls sideways\.\n {4}table\n {8}Phone: x 10, y 20, 400 × 50\n {8}Tablet:/);
    assert.match(reportText([]), /Everything fits/);
    const rows = joinScans([{ id: 'phone', label: 'Phone', found: [1, 2, 3].map((n) => item('tap', `tr:nth-child(${n}) > button.x`, { id: String(n) })) }]);
    assert.deepEqual([rows.length, rows[0].places.length, rows[0].screens[0].boxes.map(({ part }) => part)], [1, 3, ['1', '2', '3']]);
  });
  it('puts the screens into one or two rows, whichever shows them bigger', () => {
    const screens = [{ width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1440, height: 900 }];
    assert.equal(packScreens(screens, { width: 2800, height: 700 }).rows.length, 1);
    assert.equal(packScreens(screens, { width: 900, height: 900 }).rows.length, 2);
  });
  it('keeps the code that runs in other pages free of imports', () => {
    const textOf = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
    for (const path of ['../src/page/aside.js', '../src/page/overflow.js', '../src/core/page/devices.js']) assert.doesNotMatch(textOf(path), /^import /m);
    assert.doesNotMatch(scanPage.toString(), /\basideOf\b/);
    for (const path of ['../apps/cli/repokit-scan.mjs', '../src/modules/overflow-scanner/scannerFile.js']) assert.match(textOf(path), /page\/aside\.js/, path);
  });
});
