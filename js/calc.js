// Money rules. Pure functions, no screen code. Tested in tests/calc.test.mjs.
// Entry: {d:'YYYY-MM-DD', c:centreId, m:modality, s:scan, n:count, a:amount collected or null,
//         t:'pct'|'fix', v:doctor's % or rupees per scan, x:TDS %, at:created ms}
// t, v and x are copied onto the entry when it is saved, so a later change never rewrites old months.

export const pad = n => String(n).padStart(2, '0');
// Local calendar date. toISOString() would give yesterday before 05:30 in India.
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const shiftMonth = (ym, by) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
export const fyStart = ym => {
  const [y, m] = ym.split('-').map(Number);
  return m >= 4 ? y : y - 1;
};

// Doctor's share before TDS. null when it cannot be known yet.
export const shareOf = e => e.t === 'fix' ? e.n * e.v : e.a == null ? null : e.a * e.v / 100;

export function total(entries) {
  const r = { scans: 0, collected: 0, hospital: 0, fixedOnly: 0, share: 0, tds: 0, net: 0, missing: 0 };
  for (const e of entries) {
    r.scans += e.n;
    if (e.a != null) r.collected += e.a;
    const s = shareOf(e);
    if (s == null) { r.missing++; continue; }
    if (e.a == null) r.fixedOnly += s; else r.hospital += e.a - s;
    r.share += s;
    r.tds += s * e.x / 100;
  }
  r.net = r.share - r.tds;
  return r;
}

export function groupBy(entries, key) {
  const g = {};
  for (const e of entries) (g[e[key]] ||= []).push(e);
  return g;
}

export const rupees = n => {
  const r = Math.round(n);
  return (r < 0 ? '\u2212' : '') + '\u20B9' + Math.abs(r).toLocaleString('en-IN');
};

const cell = v => {
  let s = v == null ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // stops spreadsheets running it as a formula
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const r2 = n => n == null ? null : Math.round(n * 100) / 100;

export function toCSV(entries, centreName) {
  const rows = [['Date', 'Centre', 'Modality', 'Scan', 'Count', 'Collected', 'Basis', 'Your share', 'TDS', 'In hand']];
  for (const e of [...entries].sort((a, b) => a.d.localeCompare(b.d) || a.at - b.at)) {
    const s = shareOf(e), t = s == null ? null : s * e.x / 100;
    rows.push([e.d, centreName(e.c), e.m, e.s, e.n, e.a, e.t === 'fix' ? `Rs ${e.v} per scan` : `${e.v}%`, r2(s), r2(t), s == null ? null : r2(s - t)]);
  }
  return rows.map(r => r.map(cell).join(',')).join('\r\n');
}
