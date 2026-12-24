const MAX_DIFF_LINES = 400;

export function diffLines(oldText = '', newText = '') {
  const a = String(oldText || '').split(/\r?\n/);
  const b = String(newText || '').split(/\r?\n/);
  const truncated = a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES;
  const left = truncated ? a.slice(0, MAX_DIFF_LINES) : a;
  const right = truncated ? b.slice(0, MAX_DIFF_LINES) : b;

  const m = left.length;
  const n = right.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (left[i] === right[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const rows = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;

  while (i < m && j < n) {
    if (left[i] === right[j]) {
      rows.push({ type: 'same', text: left[i], oldLine: i + 1, newLine: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: 'remove', text: left[i], oldLine: i + 1, newLine: null });
      removed++;
      i++;
    } else {
      rows.push({ type: 'add', text: right[j], oldLine: null, newLine: j + 1 });
      added++;
      j++;
    }
  }
  while (i < m) {
    rows.push({ type: 'remove', text: left[i], oldLine: i + 1, newLine: null });
    removed++;
    i++;
  }
  while (j < n) {
    rows.push({ type: 'add', text: right[j], oldLine: null, newLine: j + 1 });
    added++;
    j++;
  }

  return { rows, added, removed, truncated };
}
