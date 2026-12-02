// Safe CSV generation (OWASP "CSV injection" / formula injection mitigation).
//
// A cell whose first meaningful character is = + - @ (or TAB / CR) can be executed as a formula by Excel,
// LibreOffice or Google Sheets. Attacker-controlled data (menu item names, customer names, ...) ends up in
// exports, so such cells are neutralised by prefixing a single quote, which spreadsheets treat as "text".

// Leading characters that are ignored by spreadsheet parsers or invisible, so they must not hide a formula:
// whitespace, control chars, NBSP, zero-width / bidi marks, line & paragraph separators, BOM.
// eslint-disable-next-line no-control-regex
const LEADING_IGNORABLE = /^[\s\u0000-\u001f\u007f-\u009f\u00a0\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u2064\u3000\ufeff]+/;
// Characters that start a formula (or DDE command) once leading ignorable characters are removed.
const FORMULA_START = /^[=+\-@\t\r|%]/;
// Plain numbers such as "-12", "+3.5" or "1e5" are legitimate data and are not formulas.
const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

export function neutralizeFormula(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const s = String(value ?? '');
  if (s === '') return s;
  const meaningful = s.replace(LEADING_IGNORABLE, '');
  const startsWithRiskyControl = s[0] === '\t' || s[0] === '\r' || s[0] === '\n';
  if (PLAIN_NUMBER.test(s.trim())) return s;
  if (startsWithRiskyControl || FORMULA_START.test(meaningful)) return `'${s}`;
  return s;
}

// RFC 4180 quoting on top of formula neutralisation.
export const csvCell = (value) => `"${neutralizeFormula(value).replace(/"/g, '""')}"`;

export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
