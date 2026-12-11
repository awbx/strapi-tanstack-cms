import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { csvCell, toCsv } from './csv.ts';

describe('csvCell', () => {
  it('quotes commas, quotes and line breaks', () => {
    assert.equal(csvCell('plain'), 'plain');
    assert.equal(csvCell('a, b'), '"a, b"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell('two\nlines'), '"two\nlines"');
  });

  it('defuses spreadsheet formulas', () => {
    assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
    assert.equal(csvCell('+1'), "'+1");
    assert.equal(csvCell('-1'), "'-1");
    assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  });

  it('writes empty cells for null, lists joined with ;', () => {
    assert.equal(csvCell(null), '');
    assert.equal(csvCell(undefined), '');
    assert.equal(csvCell(['title', 'slug']), 'title;slug');
  });
});

describe('toCsv', () => {
  it('writes a header and CRLF rows', () => {
    assert.equal(toCsv(['a', 'b'], [[1, null], ['x,y', 'z']]), 'a,b\r\n1,\r\n"x,y",z\r\n');
  });
});
