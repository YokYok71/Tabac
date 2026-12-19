/**
 * THE VARIETY OF THE HOME'S SUGGESTIONS, AT THE CALL SITE.
 *
 * Two user reports concerned this area — « la pipe du jour c'est un peu
 * toujours la même » (the pipe of the day is pretty much always the same),
 * then « toujours les mêmes » (always the same ones) with many open jars — and
 * both were fixed in `HomeViewV2`: the draw became a seeded shuffle
 * (`seededShuffle`), the rating stopped ranking (`ignoreRating`), eligibility
 * was narrowed to OPEN jars (`openOnly`), and a per-launch seed
 * (`homeRotationSeed`) was added to the four picks.
 *
 * MEASURED: the engines are well exercised — `suggest.test.ts` covers
 * `openOnly`, `ignoreRating` and `seededShuffle`, `homeRotation.test.ts` covers
 * the counter — and **the WIRING was not**. Six probes at the call site, FIVE
 * green across 120 cases: removing `ignoreRating`, cancelling `rotShift`,
 * removing the launch seed from the draw, removing the session count from it,
 * or bypassing `seededShuffle` entirely. Each one is an exact return to a
 * reported defect. It is the `chooseAutoSaveTarget` shape: a rule exercised
 * where it is DEFINED and not guarded where it is CALLED.
 *
 * WHAT IS ASSERTED IS THE OBSERVABLE CONSEQUENCE, never the implementation.
 * For `ignoreRating` that demands a precision that nearly produced a hollow
 * test: since the draw reshuffles AFTER the engine and `max` is 500, the
 * rating no longer decides the ORDER — what it still produces is the
 * `favorite` REASON, hence the « favori » chip on the row. That is what we pin.
 */

import { render } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AppCtx } from "../../AppContext.tsx";
import { CuratorHomeViewV2 } from "../../views/curator/HomeViewV2.tsx";
import { _resetHomeRotationForTests } from "../../utils/homeRotation.ts";

/** Frozen clock: without it the 12 h bucket moves on its own and we could no
 *  longer tell whether a variation comes from the launch or from time passing. */
const T0 = 1_800_000_000_000;

const day = (d: number) => new Date(T0 - d * 86400000).toISOString().slice(0, 10);

/** Twelve tobaccos, all with an OPEN jar and some weight — hence all eligible.
 *  A large pool is needed: over three items two different shuffles look alike
 *  too often for "it varies" to mean anything. */
function openCellar(n = 12) {
  const tobaccos = [];
  for (let i = 1; i <= n; i++) {
    tobaccos.push({
      id: i,
      brand: "Marque" + i,
      name: "Melange" + i,
      category: "Anglais",
      // Everyone at 0 except the first: that is the `ignoreRating` lever.
      rating: i === 1 ? 5 : 0,
      lots: [{ id: 100 + i, status: "jar", weightG: "40", dateOpened: day(30) }],
      aromas: [],
    });
  }
  return tobaccos;
}

function ctxWith(over: Record<string, any> = {}) {
  const tobaccos = (over as any).tobaccos || openCellar();
  const sessions = (over as any).sessions || [];
  return {
    view: "home",
    lang: "fr",
    t: (k: string) => k,
    xl: (v: any) => v,
    nav: () => {},
    setStatusFilter: () => {},
    setSearchOpen: () => {},
    setImportModal: () => {},
    setSettingsTab: () => {},
    setDetail: () => {},
    setPipeDet: () => {},
    navToInvFiltered: () => {},
    crossOpenDetail: () => {},
    pipeIsActive: (p: any) => p.status !== "finished",
    ageLabel: (d: number | null) => (d == null ? "—" : `${d}j`),
    weightUnit: "g",
    currencySymbol: "€",
    imgLocal: {},
    data: {
      tobaccos,
      pipes: [{ id: 1, brand: "Halvorsen", name: "SH", shape: "Calabash", rating: 4, status: "active" }],
      accessories: [],
      sessions,
      wishlist: [],
    },
    stats: {
      activeRefs: tobaccos.length, cellar: 0, jars: tobaccos.length, wt: 480, avg: "0.0",
      cats: [["Anglais", tobaccos.length]], brands: [],
      pipesActive: 1, pipeVal: 0, tobVal: 0,
      lotsFinished: 0, lotsOveraged: 0, lotsApproaching: 0, wish: 0,
    },
  };
}

function renderHome(ctx: any) {
  return render(
    <AppCtx.Provider value={ctx}>
      <CuratorHomeViewV2 />
    </AppCtx.Provider>,
  );
}

/** The visible blend names, in DOM order. That is what the user sees; we
 *  never read internal state. */
function shownBlends(container: HTMLElement): string[] {
  const txt = container.textContent || "";
  const out: string[] = [];
  for (const m of txt.matchAll(/Melange(\d+)/g)) {
    const v = "Melange" + m[1];
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

/** Simulates a NEW LAUNCH: `homeRotationSeed` memoises per JS context and
 *  increments a persisted counter, so clearing the memo is enough. */
function newLaunch() {
  _resetHomeRotationForTests();
}

beforeEach(() => {
  localStorage.clear();
  _resetHomeRotationForTests();
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
  _resetHomeRotationForTests();
});

describe("« Ce soir ? » — the draw varies from one launch to the next", () => {
  it("NON-VACUITY: the Home does offer blends from the cellar", () => {
    // Without this check, everything that follows would pass on a Home that
    // shows nothing at all — the "it varies" assertion would be satisfied by
    // emptiness.
    const { container } = renderHome(ctxWith());
    expect(shownBlends(container).length).toBeGreaterThan(0);
  });

  it("THE REPORTED DEFECT: eight launches do not give the same headliner eight times", () => {
    // « toujours les mêmes ». The clock is FROZEN, so the 12 h bucket does not
    // move: the only thing that changes between two renders is the launch
    // counter. If it does not flow through to the draw, this case sees the
    // same first blend eight times.
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      newLaunch();
      const { container, unmount } = renderHome(ctxWith());
      const l = shownBlends(container);
      if (l.length) seen.add(l[0]!);
      unmount();
    }
    expect(seen.size, `a single blend seen over 8 launches: ${[...seen]}`).toBeGreaterThan(1);
  });

  it("logging a SESSION reshuffles the draw, with launch and clock held constant", () => {
    // The seed's third term. Without it, smoking a pipe changes nothing in
    // what the Home proposes next — which is precisely the opposite of the
    // intended effect.
    const renderWith = (n: number) => {
      _resetHomeRotationForTests();
      localStorage.setItem("cave-sugg-rot", "7"); // same launch on both sides
      const sessions = [];
      for (let i = 1; i <= n; i++) {
        sessions.push({ id: i, tobaccoId: 99, pipeId: 1, date: day(200), duration: "30", weightG: "3" });
      }
      const { container, unmount } = renderHome(ctxWith({ sessions }));
      const l = shownBlends(container);
      unmount();
      return l.join(",");
    };
    // `tobaccoId: 99` does not exist: the sessions count towards the seed
    // without touching the eligibility or the recency of any displayed blend.
    const before = renderWith(0);
    const after = renderWith(5);
    expect(before.length, "the Home must display something on both sides").toBeGreaterThan(0);
    expect(after).not.toBe(before);
  });
});

describe("« Ce soir ? » — what the rating is NOT allowed to do", () => {
  it("a tobacco rated 5 stars does not carry the « favori » chip", () => {
    // `ignoreRating: true` removes the rating score AND the `favorite` reason.
    // Since the draw reshuffles after the engine, ORDER proves nothing here:
    // what is observable is the CHIP.
    //
    // THE FIXTURE HAD TO BE BUILT SO THAT THE CHIP IS REACHABLE, and that is
    // the heart of the case. The row only displays the FIRST reason
    // (`reasons…[0]`) and `favorite` is pushed LAST, after `aging_*`,
    // `lot_low`, `never_smoked` and `not_recent`: a never-smoked tobacco
    // therefore carries « jamais fumé » (never smoked) and the rating stays
    // invisible. A first version of this case stayed green under probe for
    // exactly that reason. Each tobacco therefore gets a RECENT session
    // (< 30 d, NOT_RECENT_DAYS) and a well-filled jar — no other reason can
    // then come before `favorite`.
    //
    // AND ALL ARE RATED 5, which is the second correction that had to be made:
    // with a single 5-star in a pool of twelve, the draw did not always show
    // it among the four rendered rows, so the probe stayed green for a reason
    // that had nothing to do with the rule. By rating everyone, the displayed
    // row carries the chip or the rule is broken — there is no third
    // possibility any more.
    const tobaccos = openCellar().map((t) => ({ ...t, rating: 5 }));
    const sessions = tobaccos.map((t, i) => ({
      id: i + 1, tobaccoId: t.id, pipeId: 1, date: day(3),
      duration: "30", rating: 4, weightG: "3",
    }));
    const { container } = renderHome(ctxWith({ tobaccos, sessions }));
    expect(shownBlends(container).length, "non-empty pool").toBeGreaterThan(0);
    expect(container.textContent || "").not.toContain("sugg_favorite");
  });
});

describe("« du moment » — both featured tiles rotate too", () => {
  /** The text of the « Tabac du moment » (tobacco of the moment) tile, isolated
   *  from the rest of the page: the same names appear in « Ce soir ? » and
   *  « À surveiller », so a global reading would say nothing about this tile. */
  function featured(container: HTMLElement, marker: string): string {
    const txt = container.textContent || "";
    const i = txt.indexOf(marker);
    if (i < 0) return "";
    return txt.slice(i, i + 80);
  }

  it("the tobacco of the moment changes from one launch to the next", () => {
    // The fourth consumer of the launch seed, and the one the « Ce soir ? »
    // draw does NOT cover: the featured tiles go through
    // `featNow = Date.now() + rotShift`, not through `shuffleSeed`. Probing
    // `rotShift = 0` left the file green before this case — it is literally the
    // « la pipe du jour c'est toujours la même » report, on the tobacco side.
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      newLaunch();
      const { container, unmount } = renderHome(ctxWith());
      const v = featured(container, "home_tobacco_of_moment");
      if (v) seen.add(v);
      unmount();
    }
    expect(
      [...seen].some((v) => /Melange\d+/.test(v)),
      "non-vacuity: the tile must name a blend",
    ).toBe(true);
    expect(seen.size, `a single featured blend over 8 launches: ${[...seen]}`).toBeGreaterThan(1);
  });
});

describe("« Ce soir ? » — a SEALED jar is never offered", () => {
  it("a cellar entirely in cellar status offers nothing to smoke tonight", () => {
    // `openOnly: true`. A sealed tin is not smokable tonight: proposing it
    // would be asking the user to open one, which the section does not say.
    const sealed = openCellar().map((t) => ({
      ...t,
      lots: [{ id: t.id + 500, status: "cellar", weightG: "50", datePurchased: day(400) }],
    }));
    const { container } = renderHome(ctxWith({ tobaccos: sealed }));
    // THE MARKER IS `home_tonight_title`, AND IT WAS VERIFIED BEFORE BEING
    // USED. A first version asserted the absence of `home_tonight_hero`, a key
    // that DOES NOT EXIST — hence an assertion that could never fail, the exact
    // hollow shape. `home_tonight_title` is rendered under `{hero && …}`, so
    // its absence does mean "no proposal".
    //
    // The blends may appear elsewhere (« À surveiller », « À point »), so we
    // do not assert their total absence: only that the « Ce soir ? » section
    // does not open.
    expect(container.textContent || "").not.toContain("home_tonight_title");

    // The positive control, without which the previous one would be satisfied
    // by a Home that never renders this section.
    const withOpenJars = renderHome(ctxWith());
    expect(
      withOpenJars.container.textContent || "",
      "control: with opened jars, the section opens",
    ).toContain("home_tonight_title");
    withOpenJars.unmount();
  });
});
