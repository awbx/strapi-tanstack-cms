import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { evaluateFormula, formulaReferences, FormulaError, parseFormula, renameInFormula } from './expression.ts';

const run = (formula: string, data: Record<string, unknown> = {}) => evaluateFormula(formula, data);

describe('formula language', () => {
  it('follows arithmetic precedence and parentheses', () => {
    assert.equal(run('1 + 2 * 3'), 7);
    assert.equal(run('(1 + 2) * 3'), 9);
    assert.equal(run('10 - 4 - 3'), 3);
    assert.equal(run('7 % 4 + -2'), 1);
    assert.equal(run('2 * .5 + 1e2'), 101);
  });

  it('reads answers by path, through repeaters', () => {
    const data = { price: 12.5, qty: 2, attendees: [{ ticket: 10 }, { ticket: 15 }, {}], fullName: { first: 'Ada' } };
    assert.equal(run('price * qty', data), 25);
    assert.equal(run('sum(attendees.ticket)', data), 25);
    assert.equal(run('count(attendees.ticket)', data), 2);
    assert.equal(run('count(attendees)', data), 3);
    assert.equal(run('attendees.1.ticket', data), 15);
    assert.equal(run('"Hi " + fullName.first', data), 'Hi Ada');
  });

  it('treats missing answers as 0 in arithmetic and empty in text', () => {
    assert.equal(run('a + b'), 0);
    assert.equal(run('price * qty', { price: 3 }), 0);
    assert.equal(run('concat("[", missing, "]")'), '[]');
  });

  it('gives null for division by zero and non-numeric arithmetic', () => {
    assert.equal(run('1 / 0'), null);
    assert.equal(run('5 % 0'), null);
    assert.equal(run('name * 2', { name: 'Ada' }), null);
  });

  it('compares, combines and branches', () => {
    assert.equal(run('plan == "pro" ? 100 : 10', { plan: 'pro' }), 100);
    assert.equal(run('plan == "pro" ? 100 : 10', { plan: 'basic' }), 10);
    assert.equal(run('qty >= 10 && express', { qty: 12, express: true }), true);
    assert.equal(run('qty > 10 or not express', { qty: 1, express: true }), false);
    assert.equal(run('"10" == 10'), true);
    assert.equal(run('"b" > "a"'), true);
    assert.equal(run('missing == null'), true);
    assert.equal(run('if(qty > 5, "bulk", "single")', { qty: 6 }), 'bulk');
    assert.equal(run('if(false, 1)'), null);
  });

  it('has its whitelist of functions', () => {
    assert.equal(run('round(2.345, 2)'), 2.35);
    assert.equal(run('round(1.005, 2)'), 1.01);
    assert.equal(run('floor(2.7) + ceil(2.1) + abs(-1)'), 6);
    assert.equal(run('min(3, 1, 2) + max(3, 1, 2)'), 4);
    assert.equal(run('avg(2, 4, null)'), 3);
    assert.equal(run('pow(2, 10)'), 1024);
    assert.equal(run('pow(2, 1000)'), null);
    assert.equal(run('coalesce(nickname, name, "friend")', { name: 'Ada' }), 'Ada');
    assert.equal(run('len("hello") + len(list)', { list: [1, 2] }), 7);
    assert.equal(run('upper(trim("  ab "))'), 'AB');
    assert.equal(run('contains(tags, "x")', { tags: ['x', 'y'] }), true);
    assert.equal(run('daysBetween(range.start, range.end)', { range: { start: '2026-01-01', end: '2026-01-31' } }), 30);
    assert.equal(run('year("2026-05-01")'), 2026);
    assert.equal(run('number("12.5") + 1'), 13.5);
    assert.match(String(run('today()')), /^\d{4}-\d{2}-\d{2}$/);
  });

  it('lists the paths a formula reads', () => {
    assert.deepEqual(formulaReferences(parseFormula('price * qty + sum(attendees.ticket) + price')), [['price'], ['qty'], ['attendees', 'ticket']]);
  });

  it('refuses syntax errors with a position', () => {
    for (const bad of ['1 +', '(1', 'a ? b', '"open', '1 $ 2', 'a..b', 'sum(1,)', '']) {
      assert.throws(() => parseFormula(bad), FormulaError, bad);
    }
    assert.throws(() => parseFormula('1 + '), /at 5/);
  });

  it('is safe: no eval, no prototype access, bounded', () => {
    assert.throws(() => parseFormula('eval("1")'), /Unknown function "eval"/);
    assert.throws(() => parseFormula('constructor.constructor("return process")()'), FormulaError);
    assert.throws(() => parseFormula('a.__proto__'), /cannot be used/);
    assert.throws(() => parseFormula('Function("x")'), /Unknown function/);
    assert.throws(() => parseFormula('x'.repeat(3000)), /longer than/);
    assert.throws(() => parseFormula(`${'('.repeat(200)}1${')'.repeat(200)}`), /nested too deeply/);
    assert.throws(() => parseFormula(Array(600).fill('1').join('+')), /too long/);
    assert.throws(() => parseFormula('round()'), /takes 1 to 2 arguments/);
    // Own properties only: inherited members are not answers.
    assert.equal(run('toString'), null);
    assert.equal(run('a.length', { a: 'abc' }), null);
    // Through an array a name applies to each item: numbers have no `length`.
    assert.deepEqual(run('a.length', { a: [1, 2] }), [null, null]);
    // A formula that does not parse evaluates to null.
    assert.equal(run('1 +'), null);
  });

  it('caps text', () => {
    const big = 'x'.repeat(9000);
    assert.equal(String(run('a + a', { a: big })).length, 10_000);
  });

  it('renames a reference and nothing else', () => {
    assert.equal(renameInFormula('qty * price + qtyMax + sum(qty)', ['qty'], 'quantity'), 'quantity * price + qtyMax + sum(quantity)');
    assert.equal(renameInFormula('sum(attendees.ticket) + ticket', ['attendees', 'ticket'], 'price'), 'sum(attendees.price) + ticket');
    assert.equal(renameInFormula('"qty" + qty', ['qty'], 'n'), '"qty" + n');
    assert.equal(renameInFormula('count(qty)', ['count'], 'x'), 'count(qty)');
  });
});
