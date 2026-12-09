import assert from "node:assert/strict";
import {test} from "node:test";
import {toCSV} from "../src/csv.js";

const lines = (text) => text.split("\r\n").slice(0, -1);

test("toCSV: columns choose order, header names them, other keys are left out", () => {
  const rows = [{country: "KE", views: 12, extra: "x"}, {country: "NG", views: null, extra: "y"}];
  const csv = toCSV(rows, {columns: ["views", "country"], header: {country: "Country"}});
  assert.deepEqual(lines(csv), ["views,Country", "12,KE", ",NG"]);
  assert.ok(csv.endsWith("\r\n"));
});

test("toCSV: without columns, the first row's keys", () => {
  assert.deepEqual(lines(toCSV([{a: 1, b: 2}, {a: 3, b: 4}])), ["a,b", "1,2", "3,4"]);
});

test("toCSV: quotes fields with commas, quotes or line breaks", () => {
  const rows = [{t: "a, b"}, {t: 'say "hi"'}, {t: "one\ntwo"}, {t: "cr\rlf"}, {t: "plain"}];
  assert.deepEqual(toCSV(rows), 't\r\n"a, b"\r\n"say ""hi"""\r\n"one\ntwo"\r\n"cr\rlf"\r\nplain\r\n');
  assert.equal(lines(toCSV([{x: 1}], {header: {x: "Views, total"}}))[0], '"Views, total"');
});

test("toCSV: null, undefined, NaN and missing keys are empty; zero and false are kept", () => {
  const rows = [{a: null, b: undefined, c: NaN, d: 0, e: false}, {}];
  assert.deepEqual(lines(toCSV(rows, {columns: ["a", "b", "c", "d", "e"]})), ["a,b,c,d,e", ",,,0,false", ",,,,"]);
});

test("toCSV: dates as ISO 8601, the day alone at UTC midnight", () => {
  const rows = [{d: new Date("2026-03-01T00:00:00Z")}, {d: new Date("2026-03-01T09:30:00Z")}, {d: new Date(NaN)}];
  assert.deepEqual(lines(toCSV(rows)), ["d", "2026-03-01", "2026-03-01T09:30:00.000Z", ""]);
});

test("toCSV: format applies per column, like Inputs.table, and skips empty values", () => {
  const names = {KE: "Kenya", CI: "Côte d'Ivoire"};
  const rows = [{country: "KE", n: 3}, {country: "CI", n: 4}, {country: null, n: 5}];
  const csv = toCSV(rows, {columns: ["country", "n"], format: {country: (c) => names[c]}});
  assert.deepEqual(lines(csv), ["country,n", "Kenya,3", "Côte d'Ivoire,4", ",5"]);
});

test("toCSV: BigInt values from DuckDB", () => {
  assert.deepEqual(lines(toCSV([{n: 12345678901234567890n}])), ["n", "12345678901234567890"]);
});

test("toCSV: Arrow rows (proxies whose fields come from toJSON), and any iterable", () => {
  // Like an apache-arrow StructRow: fields read through the proxy, listed by toJSON().
  const arrowRow = (o) => new Proxy({}, {
    get: (_, k) => (k === "toJSON" ? () => ({...o}) : o[k]),
    ownKeys: () => [],
    getOwnPropertyDescriptor: () => undefined
  });
  const table = {toArray: () => [arrowRow({lang: "sw", chats: 7}), arrowRow({lang: "en", chats: 9})]};
  assert.deepEqual(lines(toCSV(table.toArray())), ["lang,chats", "sw,7", "en,9"]);
  assert.deepEqual(lines(toCSV(table.toArray(), {columns: ["chats"]})), ["chats", "7", "9"]);
  function* gen() { yield {a: 1}; yield {a: 2}; }
  assert.deepEqual(lines(toCSV(gen())), ["a", "1", "2"]);
});

test("toCSV: no rows still writes the header", () => {
  assert.equal(toCSV([], {columns: ["a", "b"], header: {a: "A"}}), "A,b\r\n");
  assert.equal(toCSV([]), "");
});

test("toCSV: header and format ignore keys inherited from Object.prototype", () => {
  const rows = [{constructor: 1, toString: 2}];
  assert.deepEqual(lines(toCSV(rows, {columns: ["constructor", "toString"]})), ["constructor,toString", "1,2"]);
});

test("toCSV: text that would run as a spreadsheet formula starts with '", () => {
  const rows = [{t: "=1+1"}, {t: "+254 700"}, {t: "@sum"}, {t: "-x"}, {t: "-5"}, {t: -5}, {t: "a=b"}];
  assert.deepEqual(lines(toCSV(rows)), ["t", "'=1+1", "'+254 700", "'@sum", "'-x", "-5", "-5", "a=b"]);
  assert.equal(lines(toCSV([{t: '=HYPERLINK("x","y")'}]))[1], `"'=HYPERLINK(""x"",""y"")"`);
});
