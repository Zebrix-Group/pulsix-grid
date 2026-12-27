import { test } from "node:test";
import assert from "node:assert/strict";
import { csvHeader, csvAdapter, exampleCsv } from "../web/intervalCsv.ts";
import { intervalMs, maxBytes, previewIntervals } from "../web/intervals.ts";

const report = (...rows) =>
  previewIntervals(csvAdapter, [csvHeader, ...rows].join("\n"));
const single = (time, energy = "0.25", quality = "measured") =>
  [time, energy, quality].join(",");
function completeDay(time, count) {
  return Array.from({ length: count }, (_, i) =>
    single(
      new Date(Date.parse(time) + intervalMs * i)
        .toISOString()
        .replace(".000Z", "Z"),
      i === 12 ? "2" : "0.25",
      i === 12 ? "estimated" : "measured",
    ),
  );
}

for (const [start, slots] of [
  ["2026-01-15T00:00-06:00", 96],
  ["2026-03-08T00:00-06:00", 92],
  ["2026-11-01T00:00-05:00", 100],
])
  test(`Central date ${start} has ${slots} elapsed quarters`, () => {
    const data = completeDay(start, slots).reverse();
    const r = report(...data, data[0]);
    assert.equal(r.unique, slots);
    assert.equal(r.estimated, 1);
    assert.equal(r.missing, 0);
    assert.equal(r.duplicates, 1);
    assert.deepEqual(r.days, [
      {
        date: start.slice(0, 10),
        slots,
        received: slots,
        estimates: 1,
        duplicates: 1,
        totalKwh: (slots - 1) * 0.25 + 2,
        peakKw: 8,
      },
    ]);
  });

test("offsets distinguish repeated clock hours and normalize equivalent instants", () => {
  const r = report(
    single("2026-11-01T01:15-05:00"),
    single("2026-11-01T01:15-06:00"),
    single("2026-11-01T06:15:00Z"),
  );
  assert.equal(r.unique, 2);
  assert.equal(r.missing, 98);
  assert.equal(r.duplicates, 1);
  assert.equal(r.days.length, 1);
});

test("conflicting energy or quality never silently overwrites a reading", () => {
  const time = "2026-01-15T06:00Z";
  for (const row of [single(time, "1"), single(time, "0.25", "estimated")])
    assert.throws(() => report(single(time), row), /Conflicting duplicate/);
});

test("gaps include boundaries and an entire absent short day", () => {
  const r = report(
    single("2026-03-07T23:45-06:00"),
    single("2026-03-09T00:00-05:00"),
  );
  assert.deepEqual(
    r.days.map((d) => d.received),
    [1, 0, 1],
  );
  assert.equal(r.missing, 95 + 92 + 95);
  assert.ok(r.days.every((d) => d.totalKwh === null && d.peakKw === null));
});

test("quoted scalar fields, BOM and CRLF are accepted", () => {
  const r = previewIntervals(
    csvAdapter,
    '\uFEFF"interval_start","import_kwh","quality"\r\n"2026-01-01T05:45Z","0","estimated"\r\n',
  );
  assert.equal(r.days[0].date, "2025-12-31");
  assert.equal(r.estimated, 1);
});

test("reject malformed input without echoing private values", () => {
  const time = "2026-01-15T06:00Z";
  for (const text of [
    "",
    csvHeader,
    "customer_id," + csvHeader,
    ...[
      "private-canary",
      single(time) + ",extra",
      single(time, "", "measured"),
      single(time, "-1"),
      single(time, "NaN"),
      single(time, "1e3"),
      single(time, "1.0000001"),
      single(time, "1", "simulated"),
      single(time, "1", "inferred"),
      ...[
        "2026-01-01T00:00",
        "2026-02-29T03:45Z",
        "2026-02-01T01:01Z",
        "2026-01-01T00:15:30Z",
        "2026-01-01T06:00-00:00",
        "2026-01-01T00:00+15:00",
      ].map((t) => single(t)),
    ].map((s) => csvHeader + "\n" + s),
  ]) {
    assert.throws(
      () => previewIntervals(csvAdapter, text),
      (e) => e instanceof Error && !e.message.includes("private-canary"),
    );
  }
});

test("bound input size, row count and date range before walking a sparse series", () => {
  assert.throws(
    () => previewIntervals(csvAdapter, "a".repeat(maxBytes + 1)),
    /2 MiB/,
  );
  assert.throws(
    () => previewIntervals(csvAdapter, csvHeader + "\n".repeat(50001)),
    /50,000/,
  );
  const row = single("2026-01-15T06:00Z");
  assert.throws(
    () =>
      previewIntervals(
        csvAdapter,
        csvHeader + "\n" + (row + "\n").repeat(40001),
      ),
    /40,000/,
  );
  assert.throws(() => report(row, single("2030-01-01T06:00Z")), /366/);
});

test("the SDK checks the adapter and its output independently of CSV syntax", () => {
  const row = {
    startMs: Date.parse("2026-01-01T06:00Z"),
    importKwh: 1,
    quality: "measured",
  };
  const adapter = {
    version: 1,
    id: "example",
    unit: "kWh",
    intervalMinutes: 15,
    read: () => [row],
  };
  assert.equal(previewIntervals(adapter, "").adapter, "example");
  for (const change of [
    { version: 2 },
    { unit: "kW" },
    { intervalMinutes: 30 },
  ])
    assert.throws(
      () => previewIntervals({ ...adapter, ...change }, ""),
      /v1 adapter/,
    );
  for (const change of [
    { importKwh: -1 },
    { startMs: row.startMs + 100 },
    { quality: "unknown" },
  ])
    assert.throws(
      () =>
        previewIntervals(
          { ...adapter, read: () => [{ ...row, ...change }] },
          "",
        ),
      /Reading 1/,
    );
});

test("synthetic example demonstrates an estimate, a gap and a duplicate", () => {
  const r = previewIntervals(csvAdapter, exampleCsv());
  assert.deepEqual(
    [r.unique, r.missing, r.duplicates, r.estimated],
    [191, 1, 1, 1],
  );
  assert.deepEqual(
    r.days.map((d) => [d.totalKwh, d.peakKw]),
    [
      [74, 6],
      [null, null],
    ],
  );
});
