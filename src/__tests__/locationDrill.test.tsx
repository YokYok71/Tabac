// The Stats « Lieux » drill-down, end to end on the real App: a city bar opens
// the journal filtered on that city, the chip's × clears it, and a country bar
// filters on the country alone. Every link of that chain is a string — the
// `kind` App switches on, the ctx key JournalView reads, the field stats.ts
// aggregates — so a rename that misses one link leaves every unit test green
// while the bar silently lands on an unfiltered journal. This test is the one
// place that walks the whole chain.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, act, fireEvent } from "@testing-library/react";

vi.mock("../utils/imgCache.ts", async () => {
  const real: any = await vi.importActual("../utils/imgCache.ts");
  return {
    ...real,
    imgCache: {
      open: () => Promise.resolve(null),
      get: () => Promise.resolve(undefined),
      put: () => Promise.resolve(true),
      clear: () => Promise.resolve(),
    },
    gcOrphans: () => Promise.resolve(0),
  };
});

// Render the REAL Stats and Journal views side by side under the real App
// provider; the rest of the Curator shell is not needed for this path.
let CTX: any = null;
vi.mock("../CuratorApp.tsx", async () => {
  const R: any = await vi.importActual("react");
  const { useAppCtx }: any = await vi.importActual("../AppContext");
  const { CuratorStatsView }: any = await vi.importActual("../views/curator/StatsView.tsx");
  const { CuratorJournalView }: any = await vi.importActual("../views/curator/JournalView.tsx");
  function Probe() {
    const ctx = useAppCtx();
    // Publish the live ctx to the test from an effect: a render-time
    // reassignment of a module variable is what the React compiler rule bans.
    R.useLayoutEffect(() => { CTX = ctx; });
    return R.createElement("div", null,
      R.createElement(CuratorStatsView), R.createElement(CuratorJournalView));
  }
  return { CuratorApp: Probe, default: Probe };
});

import App from "../App";
import { SK } from "../constants";

const S = (id: number, date: string, city: string, country: string) => ({
  id, uid: "s" + id, tobaccoId: 1, lotId: 5, pipeId: 1, date, time: "20:00", duration: 30, weightG: "1",
  locationCity: city, locationCountry: country,
});
const CELLAR = {
  tobaccos: [
    { id: 1, uid: "u1", name: "Duskfall", brand: "Halvorsen", category: "Virginia",
      lots: [{ id: 5, uid: "l5", status: "jar", weightInitial: "50", weightG: "46", dateOpened: "2026-11-01", originalStatus: "jar" }] },
  ],
  pipes: [{ id: 1, uid: "p1", brand: "Ostrava", name: "Billiard" }],
  accessories: [], wishlist: [],
  sessions: [
    S(1, "2026-11-02", "Paris", "France"),
    S(2, "2026-11-03", "Paris", "France"),
    S(3, "2026-11-04", "Lyon", "France"),
    S(4, "2026-11-05", "Berlin", "Deutschland"),
  ],
  nxT: 2, nxP: 2, nxA: 1, nxJ: 5, nxW: 1,
};

async function settle() { await act(async () => { await new Promise((r) => setTimeout(r, 60)); }); }
async function mount() {
  localStorage.setItem(SK, JSON.stringify(CELLAR));
  localStorage.setItem("cave-terms-accepted", "1");
  localStorage.setItem("cave-curator-welcomed", "1");
  localStorage.setItem("cave-last-export-ts", String(Date.now()));
  let r: any;
  await act(async () => { r = render(<App />); });
  await settle();
  return r;
}

beforeEach(() => { localStorage.clear(); CTX = null; });

// Journal cards render the formatted date: count the sessions listed by them.
const listed = (c: HTMLElement) => {
  const txt = c.textContent || "";
  return ["02.11.2026", "03.11.2026", "04.11.2026", "05.11.2026"].filter((d) => txt.includes(d)).length;
};
const statsBar = (c: HTMLElement, label: RegExp) =>
  Array.from(c.querySelectorAll('[role="button"]'))
    .find((el) => label.test(el.getAttribute("aria-label") || "")) as HTMLElement | undefined;

describe("Stats location bars drill into the journal (real App)", () => {
  it("a city bar filters on the city, the chip clears it, a country bar filters on the country", async () => {
    const { container } = await mount();
    await act(async () => { CTX.nav("journal"); });
    await settle();
    expect(listed(container), "fixture: all four sessions in the journal").toBe(4);

    await act(async () => { CTX.nav("stats"); });
    await settle();
    const parisBar = statsBar(container, /^Paris · /);
    expect(parisBar, "the Paris city bar renders in Stats").toBeTruthy();
    await act(async () => { fireEvent.click(parisBar!); });
    await settle();
    expect(CTX.view).toBe("journal");
    expect(CTX.journalFilterCity, "the city bar sets the city filter").toBe("Paris");
    expect(CTX.journalFilterCountry, "and leaves the country filter empty").toBe("");
    expect(listed(container), "only the two Paris sessions are listed").toBe(2);

    const clearBtn = container.querySelector(
      'button[aria-label="' + CTX.t("aria_clear_location_filter") + '"]') as HTMLElement | null;
    expect(clearBtn, "the location chip carries its clear button").toBeTruthy();
    await act(async () => { fireEvent.click(clearBtn!); });
    await settle();
    expect(CTX.journalFilterCity, "the chip's clear button empties the city filter").toBe("");
    expect(listed(container), "all four sessions are back").toBe(4);

    await act(async () => { CTX.nav("stats"); });
    await settle();
    const germanyBar = statsBar(container, /(Deutschland|Germany|Allemagne) · /);
    expect(germanyBar, "the Germany country bar renders in Stats").toBeTruthy();
    await act(async () => { fireEvent.click(germanyBar!); });
    await settle();
    expect(CTX.journalFilterCity, "the country bar leaves the city filter empty").toBe("");
    expect(CTX.journalFilterCountry, "the country bar sets the country filter").not.toBe("");
    expect(listed(container), "only the Berlin session is listed").toBe(1);
  });
});
