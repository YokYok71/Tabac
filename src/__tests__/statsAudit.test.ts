// The statistics audit — each figure it found wrong, pinned on the function
// that produces it. Each case names what the user saw.
import { describe, it, expect, afterEach } from "vitest";
import { computeChartStats, topPairings } from "../utils/stats";
import { lotAgingStatus, calendarDaysBetween, parseLocalDate } from "../utils";
import { buildCollectionReport } from "../utils/collectionReport";

describe("ounce figures keep the ounce grid (2 dp)", () => {
  it("four 0.11 oz bowls in one month read 0.44, not 0.4", () => {
    const now = new Date(2026, 10, 20);
    const sessions = [1, 2, 3, 4].map((i) => ({ id: i, date: "2026-11-0" + i, weightG: "0.11", duration: "30", tobaccoId: 1, pipeId: 1 }));
    const st = computeChartStats([], [], sessions as any, [], [], now);
    const nov = st.monthlyWeight.find((m) => m[0] === "2026-11");
    expect(nov && nov[1]).toBeCloseTo(0.44, 5);
  });

  it("an unweighed lot puts no « 0g » row in the stock-by-category chart", () => {
    const tobs = [{ id: 1, brand: "A", name: "B", category: "Burley", lots: [{ id: 1, status: "cellar", weightG: "" }] }];
    const st = computeChartStats(tobs as any, [], [], [], []);
    expect(st.catW.find((e) => e[0] === "Burley")).toBeUndefined();
  });
});

describe("top pairings resolve BEFORE cutting to the limit", () => {
  it("a deleted entity does not take one of the five places", () => {
    const sessions: any[] = [];
    // tobacco 99 is gone (most sessions); tobaccos 1..6 are live.
    for (let i = 0; i < 9; i++) sessions.push({ pipeId: 7, tobaccoId: 99 });
    [1, 2, 3, 4, 5, 6].forEach((t) => { for (let i = 0; i < 7 - t; i++) sessions.push({ pipeId: 7, tobaccoId: t }); });
    const out = topPairings(sessions, "pipeId", 7, "tobaccoId", (id) => (id === "99" ? null : { id }), 5);
    expect(out).toHaveLength(5);
    expect(out.map((r: any) => r.entity.id)).toEqual(["1", "2", "3", "4", "5"]);
  });
});

describe("« À fumer rapidement » and the aging alerts skip an EMPTY tin", () => {
  const old = { status: "cellar", dateProduction: "2010-01-01" };
  it("explicit 0 g → no aging status; unweighed '' still ages", () => {
    expect(lotAgingStatus({ ...old, weightG: "0" } as any, "5")).toBeNull();
    expect(lotAgingStatus({ ...old, weightG: "" } as any, "5")).toBe("overaged");
    expect(lotAgingStatus({ ...old, weightG: "50" } as any, "5")).toBe("overaged");
  });
});

describe("calendar days across a daylight-saving change", () => {
  const prevTz = process.env.TZ;
  afterEach(() => { process.env.TZ = prevTz; });
  it("Paris, 00:30 on 30 March 2026: a date two days back is 2, not 1", () => {
    process.env.TZ = "Europe/Paris";
    const now = new Date(2026, 2, 30, 0, 30).getTime();
    // Non-vacuity: the naive formula really is wrong here, or this proves nothing.
    expect(Math.floor((now - parseLocalDate("2026-03-28")) / 864e5)).toBe(1);
    expect(calendarDaysBetween(parseLocalDate("2026-03-28"), now)).toBe(2);
    expect(calendarDaysBetween(parseLocalDate("2026-03-29"), now)).toBe(1);
  });
});

describe("the collection report values only what is IN the collection", () => {
  it("leaves out a finished pipe and a retired accessory (the user's decision)", () => {
    const labels: any = new Proxy({}, { get: (_t, k) => String(k) });
    const html = buildCollectionReport({
      tobaccos: [],
      pipes: [{ id: 1, brand: "Kept", name: "Pipe", price: "100" }, { id: 2, brand: "Gone", name: "Pipe", price: "60", status: "finished" }],
      accessories: [{ id: 1, brand: "KeptAcc", name: "x", price: "10" }, { id: 2, brand: "GoneAcc", name: "y", price: "30", status: "retired" }],
    }, { labels, currencySymbol: "€", weightUnit: "g", dateStr: "2026-11-28" } as any);
    expect(html).toContain("Kept");
    expect(html).not.toContain("Gone");
    expect(html).not.toContain("GoneAcc");
  });
});
