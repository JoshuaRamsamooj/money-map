import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyMapping, detectMapping, latestBalance, parseAmount, parseCsv, parseDate } from '../src/ingestion/csv.js';
import { categorize } from '../src/ingestion/categorize.js';

test('parseCsv handles quotes, commas in fields, CRLF and BOM', () => {
  const rows = parseCsv('﻿Date,Description,Amount\r\n2025-01-02,"Coffee, ""large""",-4.50\r\n\r\n2025-01-03,Pay,100\n');
  assert.deepEqual(rows, [
    ['Date', 'Description', 'Amount'],
    ['2025-01-02', 'Coffee, "large"', '-4.50'],
    ['2025-01-03', 'Pay', '100'],
  ]);
  assert.deepEqual(parseCsv('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
});

test('parseAmount understands bank formats', () => {
  assert.equal(parseAmount('$1,234.56'), 123456);
  assert.equal(parseAmount('(12.00)'), -1200);
  assert.equal(parseAmount('-$5'), -500);
  assert.equal(parseAmount('12.00-'), -1200);
  assert.equal(parseAmount('1.234,56'), 123456);
  assert.equal(parseAmount('50.00 DR'), -5000);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('abc'), null);
});

test('parseDate supports common formats and rejects invalid dates', () => {
  assert.equal(parseDate('2025-01-05', 'MDY'), '2025-01-05');
  assert.equal(parseDate('01/05/2025', 'MDY'), '2025-01-05');
  assert.equal(parseDate('05/01/2025', 'DMY'), '2025-01-05');
  assert.equal(parseDate('Jan 5, 2025', 'MDY'), '2025-01-05');
  assert.equal(parseDate('5 Jan 2025', 'MDY'), '2025-01-05');
  assert.equal(parseDate('20250105', 'MDY'), '2025-01-05');
  assert.equal(parseDate('02/30/2025', 'MDY'), null);
});

test('detects header-based single amount column', () => {
  const rows = parseCsv('Transaction Date,Description,Amount,Balance\n2025-01-02,Coffee,-4.50,995.50\n2025-01-01,Payroll,1000,1000');
  const m = detectMapping(rows);
  assert.equal(m.hasHeader, true);
  assert.deepEqual([m.date, m.description, m.amount, m.balance], [0, 1, 2, 3]);
  const { items, errors } = applyMapping(rows, m);
  assert.equal(errors.length, 0);
  assert.equal(items[0].amount, -450);
  // file is newest-first; latest row is the first one
  assert.equal(latestBalance(items), 99550);
});

test('detects headerless debit/credit/balance layout (TD style)', () => {
  const rows = parseCsv('01/02/2025,STARBUCKS #123,4.50,,995.50\n01/03/2025,PAYROLL ACME,,1000.00,1995.50\n01/15/2025,RENT,900.00,,1095.50');
  const m = detectMapping(rows);
  assert.equal(m.hasHeader, false);
  assert.deepEqual([m.date, m.description, m.debit, m.credit, m.balance], [0, 1, 2, 3, 4]);
  const { items } = applyMapping(rows, m);
  assert.deepEqual(items.map((i) => i.amount), [-450, 100000, -90000]);
  assert.equal(latestBalance(items), 109550);
});

test('detects DD/MM dates and reports bad rows', () => {
  const rows = parseCsv('Date,Payee,Amount\n25/01/2025,Shop,-10\n03/02/2025,Shop,-5\nnot a date,Oops,-1');
  const m = detectMapping(rows);
  assert.equal(m.dateFormat, 'DMY');
  const { items, errors } = applyMapping(rows, m);
  assert.deepEqual(items.map((i) => i.date), ['2025-01-25', '2025-02-03']);
  assert.equal(errors.length, 1);
});

test('categorizer', () => {
  assert.equal(categorize('STARBUCKS #1234', -450), 'Dining');
  assert.equal(categorize('PAYMENT - THANK YOU', 50000), 'Transfer');
  assert.equal(categorize('ACME CORP PAYROLL', 250000), 'Income');
  assert.equal(categorize('LOBLAWS 1029', -8000), 'Groceries');
  assert.equal(categorize('Random thing', -100), 'Other');
  // paying off a credit card is a transfer between your own accounts, not spending
  assert.equal(categorize('MAPLE VISA PAYMENT', -150000), 'Transfer');
  assert.equal(categorize('AMEX PYMT', -20000), 'Transfer');
  assert.equal(categorize('PAYMENT TO MASTERCARD', -20000), 'Transfer');
  assert.equal(categorize('VISA PAYMENT', 150000), 'Transfer');
  assert.equal(categorize('VISA GIFT CARD', -5000), 'Other');
  assert.equal(categorize('MORTGAGE PAYMENT', -200000), 'Housing');
  assert.equal(categorize('CAR LOAN PAYMENT', -40000), 'Other');
});
