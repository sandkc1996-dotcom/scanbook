import test from 'node:test';
import assert from 'node:assert/strict';
import { ymd, shiftMonth, fyStart, total, rupees, toCSV } from '../js/calc.js';
const e = o => ({ d: '2026-12-28', c: 'a', m: 'USG', s: 'KUB', n: 1, a: null, t: 'pct', v: 60, x: 10, at: 1, ...o });

test('60:40 with 10% TDS: 10,000 collected gives 6,000 share, 600 TDS, 5,400 in hand', () => {
  const t = total([e({ n: 5, a: 10000 })]);
  assert.deepEqual([t.collected, t.hospital, t.share, t.tds, t.net, t.scans], [10000, 4000, 6000, 600, 5400, 5]);
});
test('different splits and TDS per entry add up', () => {
  const t = total([e({ a: 1500 }), e({ m: 'MRI', a: 8000, v: 40, x: 0 })]);
  assert.equal(t.share, 900 + 3200); assert.equal(t.tds, 90); assert.equal(t.net, 4010);
});
test('an entry without an amount is counted as missing, never as zero income', () => {
  const t = total([e({}), e({ a: 0 })]);
  assert.equal(t.missing, 1); assert.equal(t.scans, 2); assert.equal(t.share, 0);
});
test('per-scan fee works without an amount, and the slip still balances', () => {
  const t = total([e({ t: 'fix', v: 300, n: 4 }), e({ t: 'fix', v: 300, n: 2, a: 3000 }), e({ a: 1000 })]);
  assert.equal(t.missing, 0); assert.equal(t.share, 1200 + 600 + 600);
  assert.equal(t.collected - t.hospital + t.fixedOnly, t.share);
});
test('dates use the phone clock, so 1 am in India is still the new day', () => {
  assert.equal(ymd(new Date(2027, 0, 1, 1, 0)), '2027-01-01');
  assert.equal(shiftMonth('2026-12', 1), '2027-01'); assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(fyStart('2027-03'), 2026); assert.equal(fyStart('2026-04'), 2026);
});
test('Indian digit grouping', () => { assert.equal(rupees(1234567.5), '₹12,34,568'); assert.equal(rupees(-50), '−₹50'); });
test('CSV quotes commas and defuses formulas', () => {
  const c = toCSV([e({ s: '=HYPERLINK("x")', a: 1000 })], () => 'City, Main');
  assert.match(c, /"City, Main"/); assert.match(c, /"'=HYPERLINK/); assert.match(c, /1000,60%,600,60,540$/);
});
