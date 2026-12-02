// Run with: node --test src/utils
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, toCsv, neutralizeFormula } from './csv.js';

test('neutralizes every dangerous formula prefix', () => {
  for (const evil of ['=1+1', '+SUM(A1:A9)', '-2+3+cmd', '@SUM(1)', '\t=1+1', '\r=1+1', '=HYPERLINK("http://evil","x")', '|calc', '%x']) {
    const out = neutralizeFormula(evil);
    assert.ok(out.startsWith("'"), `not neutralized: ${JSON.stringify(evil)}`);
  }
});

test('handles leading whitespace / control / invisible characters before the prefix', () => {
  for (const evil of [' =1+1', '   +1+1', '\u0000=1+1', '\u0001@x', '\n=1+1', '\u00a0=1+1', '\u200b=1+1', '\ufeff=1+1', '\u2028-1+1', ' \t =cmd|x', '\u3000@SUM(1)']) {
    assert.ok(neutralizeFormula(evil).startsWith("'"), `not neutralized: ${JSON.stringify(evil)}`);
  }
});

test('exported cell cannot start with a formula character inside quotes', () => {
  for (const evil of ['=cmd|" /C calc"!A0', '@SUM(1+1)*cmd|x', '+1+1', '-1+1']) {
    const cell = csvCell(evil);
    assert.match(cell, /^"'/);
  }
  assert.equal(csvCell('=1+1'), `"'=1+1"`);
});

test('preserves legitimate report data', () => {
  assert.equal(csvCell('Chicken Karahi'), '"Chicken Karahi"');
  assert.equal(csvCell(1150), '"1150"');
  assert.equal(csvCell(-250), '"-250"'); // real negative number stays a number
  assert.equal(csvCell('-250.50'), '"-250.50"');
  assert.equal(csvCell('+923001234567'.slice(0, 0) + '2026-12-02'), '"2026-12-02"');
  assert.equal(csvCell(0), '"0"');
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell(undefined), '""');
  assert.equal(csvCell('Rs. 5 - discount'), '"Rs. 5 - discount"'); // dangerous char not at start
  assert.equal(csvCell('Fish & Chips, large'), '"Fish & Chips, large"');
});

test('escapes quotes and keeps CSV structure', () => {
  assert.equal(csvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(toCsv([['a', '=1+1'], ['b', 2]]), `"a","'=1+1"\r\n"b","2"`);
});

test('handles non-finite numbers and non-strings', () => {
  assert.equal(csvCell(NaN), '""');
  assert.equal(csvCell(Infinity), '""');
  assert.equal(csvCell(true), '"true"');
});
