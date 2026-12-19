// EB (Error Boundary) — chunk-load error detection &
// auto-recovery. Locks the three branches added on top of the legacy
// "Erreur de rendu" fallback:
//   1. unrelated error  → original render-error UI
//   2. chunk-load error, first hit within 30 s window  → "Recovering…"
//   3. chunk-load error, second hit within 30 s window  → manual
//      "Clear cache and reload" UI (auto-recovery suppressed)

import { render, screen, act } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { EB } from "../App.tsx";

// Stub the harsh side effects so the auto-recovery branch can run
// without actually reloading jsdom or wiping anything real.
beforeEach(() => {
  localStorage.clear();
  // Spy on console.error so React's "uncaught error" noise doesn't
  // pollute the test output.
  vi.spyOn(console, "error").mockImplementation(() => {});
  // jsdom has no caches API and no SW registration — the recovery
  // path silently no-ops, then calls location.reload(). Patch
  // reload so it doesn't throw "not implemented".
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...window.location, reload: vi.fn() },
  });
  // By default the app is REACHABLE. The purge now probes the network before
  // deleting anything (« en ligne » ≠ « joignable », online ≠ reachable — see the
  // block at the bottom), and without this answer jsdom has no `fetch` at all:
  // every historical case would end up in the « refusal » branch, i.e.
  // measuring something other than what it says it measures.
  (globalThis as any).fetch = vi.fn(async () => ({
    ok: true, status: 200,
    text: async () => '<!doctype html><div id="root"></div>',
  }));
});

function ThrowOnRender({ error }: { error: any }): null {
  throw error;
}

describe("EB — render error fallback (legacy branch)", () => {
  it("renders the generic render-error UI for an unrelated error", () => {
    const err = new Error("Something broke in a view");
    render(
      <EB>
        <ThrowOnRender error={err} />
      </EB>
    );
    // ENGLISH with no cave-lang (it was French once). English is the only
    // compiled-in dictionary and the app's stated fallback,
    // so the boundary must agree with App.tsx rather than keep the old "fr".
    expect(screen.getByText(/Render error/i)).toBeTruthy();
    expect(screen.getByText(/Something broke in a view/i)).toBeTruthy();
    // No chunk-flag was written.
    expect(localStorage.getItem("cave-eb-recovery-ts")).toBeNull();
  });

  it("falls back to ENGLISH — not French — when the active dictionary is absent", () => {
    // The case the boundary exists for: a chunk failed to load, so `LANG[lang]`
    // is missing. Earlier the fallback was `LANG.fr`, itself undefined since
    // The string table collapsed to {} and every label dropped to a
    // hardcoded FRENCH literal, shown to a German user.
    localStorage.setItem("cave-lang", "zz");
    render(
      <EB>
        <ThrowOnRender error={new Error("boom")} />
      </EB>
    );
    expect(screen.getByText(/Render error/i)).toBeTruthy();
    expect(screen.queryByText(/Erreur de rendu/i)).toBeNull();
  });
});

describe("EB — chunk load error auto-recovery", () => {
  it("detects 'Importing a module script failed' and shows the recovering UI", async () => {
    const err = new TypeError("Importing a module script failed.");
    render(
      <EB>
        <ThrowOnRender error={err} />
      </EB>
    );
    expect(screen.getByText(/Passage à la dernière version|Switching to the latest/i)).toBeTruthy();
    // Flag was written for anti-loop (in componentDidCatch).
    expect(localStorage.getItem("cave-eb-recovery-ts")).not.toBeNull();
    // Recovery side-effect: location.reload was dispatched.
    // NOW ASYNCHRONOUS, and that is a hardening, not a weakening: the purge
    // probes the network before deleting, so the reload arrives after a `fetch`
    // round-trip instead of a microtask. The assertion is the same; only the
    // wait changed.
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(window.location.reload).toHaveBeenCalled();
  });

  it("detects 'Failed to fetch dynamically imported module' likewise", () => {
    const err = new TypeError("Failed to fetch dynamically imported module: https://x/y.js");
    render(
      <EB>
        <ThrowOnRender error={err} />
      </EB>
    );
    expect(screen.getByText(/Passage à la dernière version|Switching to the latest/i)).toBeTruthy();
  });

  it("suppresses auto-recovery and shows manual UI when a recent flag exists", () => {
    // Simulate a previous purge-and-reload that already happened 10s ago.
    localStorage.setItem("cave-eb-recovery-ts", String(Date.now() - 10_000));
    const err = new TypeError("Importing a module script failed.");
    render(
      <EB>
        <ThrowOnRender error={err} />
      </EB>
    );
    // No "recovering" — instead the explicit retry button is offered.
    expect(screen.queryByText(/Passage à la dernière version|Switching to the latest/i)).toBeNull();
    expect(screen.getByText(/Mise à jour incomplète|Update incomplete/i)).toBeTruthy();
    expect(screen.getByRole("button")).toBeTruthy();
  });

  it("re-arms auto-recovery once the flag is older than 30 s", () => {
    // Old flag — well past the anti-loop window.
    localStorage.setItem("cave-eb-recovery-ts", String(Date.now() - 60_000));
    const err = new TypeError("Importing a module script failed.");
    render(
      <EB>
        <ThrowOnRender error={err} />
      </EB>
    );
    expect(screen.getByText(/Passage à la dernière version|Switching to the latest/i)).toBeTruthy();
    // Flag was refreshed by componentDidCatch — within the last 2 s.
    const fresh = parseInt(localStorage.getItem("cave-eb-recovery-ts") || "0", 10);
    expect(Date.now() - fresh).toBeLessThan(2_000);
  });

  // A FUTURE stamp (clock corrected backward /
  // forged) must NOT permanently pin the manual screen — earlier `Date.now() -
  // last` was negative, so `>= 30000` was false → recovering stayed false
  // forever. Now an invalid/future stamp is treated as "no recent recovery".
  it("re-arms auto-recovery when the flag is in the FUTURE (clock skew)", () => {
    localStorage.setItem("cave-eb-recovery-ts", String(Date.now() + 60 * 60 * 1000));
    const err = new TypeError("Importing a module script failed.");
    render(
      <EB>
        <ThrowOnRender error={err} />
      </EB>
    );
    expect(screen.getByText(/Passage à la dernière version|Switching to the latest/i)).toBeTruthy();
  });

  it("re-arms auto-recovery when the flag is non-numeric garbage", () => {
    localStorage.setItem("cave-eb-recovery-ts", "not-a-number");
    const err = new TypeError("Importing a module script failed.");
    render(
      <EB>
        <ThrowOnRender error={err} />
      </EB>
    );
    expect(screen.getByText(/Passage à la dernière version|Switching to the latest/i)).toBeTruthy();
  });
});

describe("EB — manual retry button", () => {
  it("invokes purgeCachesAndReload via location.reload when clicked", async () => {
    localStorage.setItem("cave-eb-recovery-ts", String(Date.now() - 10_000));
    const err = new TypeError("Importing a module script failed.");
    render(
      <EB>
        <ThrowOnRender error={err} />
      </EB>
    );
    const btn = screen.getByRole("button");
    await act(async () => {
      btn.click();
      // Two microtasks are no longer enough: the chain now includes a probe
      // `fetch` AND reading its body. One turn of the event loop covers
      // both.
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(window.location.reload).toHaveBeenCalled();
  });
});

// ── offline must never destroy the installed app ─────────────────

describe("EB — a chunk miss while OFFLINE does not purge", () => {
  // AUDIT HIGH. The recovery is triggered by a failed dynamic import, and
  // offline a lazy chunk the user has never opened fails exactly that way (the
  // SW returns 503 on a cache miss it cannot fetch). So tapping an unvisited
  // tab on a plane deleted every Cache Storage entry and every SW registration,
  // then reloaded with no network to refill them — the working offline app,
  // gone, unbootable until connectivity returns. The identical guard already
  // existed at the sibling call site.
  const chunkErr = new Error("Importing a module script failed.");

  function offline(v: boolean) {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => !v });
  }
  afterEach(() => { Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true }); });

  it("does not claim to be recovering when offline", () => {
    offline(true);
    localStorage.removeItem("cave-eb-recovery-ts");
    expect(EB.getDerivedStateFromError(chunkErr).recovering).toBe(false);
  });

  it("still auto-recovers when online", () => {
    offline(false);
    localStorage.removeItem("cave-eb-recovery-ts");
    expect(EB.getDerivedStateFromError(chunkErr).recovering).toBe(true);
  });
});

// ── « en ligne » is not « joignable » (online is not reachable) ──────────
//
// MEASURED in Chromium, server down, network interface up:
//
//   before the tap: {sw:1, caches:1, onLine:true, root:1}
//   after the tap:  {sw:-1, caches:-1, root:-1, url:"chrome-error://chromewebdata/"}
//   text on screen: « This site can't be reached — ERR_CONNECTION_REFUSED »
//
// The existing guard is `navigator.onLine === false`, and `onLine` only says
// that an INTERFACE exists — not that the site answers. A captive portal
// (hotel, airport, train), a mobile radio with no data, a DNS failure, a
// corporate firewall, a deploy window: in every one of these cases `onLine`
// is `true`, the guard lets it through, and the app destroys its own offline
// copy to reload into the void.
//
// The sibling page `reset.html` has EXACTLY this hardened guard, and its
// comment lists these same cases — the missing-from-the-neighbour pattern,
// once more, in the other direction.
//
// The deciding asymmetry, also already written on `reset.html`: a probe that
// wrongly fails costs one tap and deletes NOTHING; a probe that wrongly
// passes leaves the user without an application. So it leans towards refusal.

describe("EB — « online » is not enough: the site must be REACHABLE", () => {
  const chunkErr = new Error("Importing a module script failed.");
  let fetchMock: any;

  beforeEach(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    // jsdom has neither caches nor a SW: we install them so we can COUNT purges.
    (globalThis as any).caches = {
      keys: vi.fn(async () => ["cave-tabac-v1-0-1"]),
      delete: vi.fn(async () => true),
      open: vi.fn(async () => ({ keys: async () => [], put: async () => {} })),
    };
    (navigator as any).serviceWorker = {
      getRegistrations: vi.fn(async () => [{ unregister: vi.fn(async () => true) }]),
    };
  });
  afterEach(() => {
    delete (globalThis as any).caches;
    delete (navigator as any).serviceWorker;
    fetchMock = null;
  });

  function probeAnswers(kind: "ok" | "refused" | "portal" | "5xx") {
    fetchMock = vi.fn(async () => {
      if (kind === "refused") throw new TypeError("Failed to fetch");
      if (kind === "5xx") return { ok: false, status: 503, text: async () => "" } as any;
      // A captive portal answers 200 with ITS OWN page: `res.ok` alone would accept it.
      if (kind === "portal") return { ok: true, status: 200, text: async () => "<html><body>Connectez-vous au wifi de l'hôtel</body></html>" } as any;
      return { ok: true, status: 200, text: async () => '<!doctype html><div id="root"></div>' } as any;
    });
    (globalThis as any).fetch = fetchMock;
  }

  async function tapAndSettle() {
    render(<EB><ThrowOnRender error={chunkErr} /></EB>);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }

  it("purges NOTHING when the server refuses the connection, despite onLine=true", async () => {
    probeAnswers("refused");
    localStorage.removeItem("cave-eb-recovery-ts");
    await tapAndSettle();
    expect((globalThis as any).caches.delete, "a cache was deleted while the site is unreachable")
      .not.toHaveBeenCalled();
    expect(window.location.reload, "the app reloaded into the void").not.toHaveBeenCalled();
  });

  it("purges NOTHING behind a captive portal (200, but it is not the app)", async () => {
    // The case `res.ok` alone lets through, and the reason the probe reads the
    // BODY.
    probeAnswers("portal");
    localStorage.removeItem("cave-eb-recovery-ts");
    await tapAndSettle();
    expect((globalThis as any).caches.delete).not.toHaveBeenCalled();
    expect(window.location.reload).not.toHaveBeenCalled();
  });

  it("purges NOTHING on a 5xx (half-online deploy)", async () => {
    probeAnswers("5xx");
    localStorage.removeItem("cave-eb-recovery-ts");
    await tapAndSettle();
    expect((globalThis as any).caches.delete).not.toHaveBeenCalled();
    expect(window.location.reload).not.toHaveBeenCalled();
  });

  it("purges AND reloads when the app really RESPONDS — the guard is not a blanket refusal", async () => {
    // The counterweight: without this case, a probe that always refused would
    // pass the three cases above while breaking the legitimate recovery, which
    // is the ordinary path after every deploy.
    probeAnswers("ok");
    localStorage.removeItem("cave-eb-recovery-ts");
    await tapAndSettle();
    expect((globalThis as any).caches.delete).toHaveBeenCalled();
    expect(window.location.reload).toHaveBeenCalled();
  });

  it("the probe bypasses the service worker (cache: no-store)", async () => {
    // `sw.js` returns early for a `no-store` request (its third guard), and
    // that is what makes the answer trustworthy: without it the probe would be
    // satisfied by the very cache we are about to destroy.
    probeAnswers("ok");
    localStorage.removeItem("cave-eb-recovery-ts");
    await tapAndSettle();
    expect(fetchMock).toHaveBeenCalled();
    const opts = fetchMock.mock.calls[0]![1];
    expect(opts && opts.cache, "the probe is not no-store — the SW can answer it").toBe("no-store");
  });

  it("the manual button SAYS it refused, instead of doing nothing", async () => {
    // A button that refuses silently is indistinguishable from a broken one —
    // and this screen is reached ONLY in the situation where refusing is the
    // right answer, so silence would be the rule there rather than the exception.
    probeAnswers("refused");
    localStorage.setItem("cave-eb-recovery-ts", String(Date.now() - 10_000));
    render(<EB><ThrowOnRender error={chunkErr} /></EB>);
    const btn = screen.getByRole("button");
    await act(async () => { btn.click(); await new Promise((r) => setTimeout(r, 0)); });
    expect((globalThis as any).caches.delete).not.toHaveBeenCalled();
    expect(window.location.reload).not.toHaveBeenCalled();
    expect(screen.getByText(/injoignable|unreachable/i),
      "the refusal is announced nowhere").toBeTruthy();
  });

  it("says NOTHING until the user has tapped — the message is not decorative", async () => {
    // Counterweight: a message shown up front would turn the screen into a
    // permanent verdict, including for the ordinary cause (a deploy), where the
    // button works perfectly.
    probeAnswers("refused");
    localStorage.setItem("cave-eb-recovery-ts", String(Date.now() - 10_000));
    render(<EB><ThrowOnRender error={chunkErr} /></EB>);
    expect(screen.queryByText(/injoignable|unreachable/i)).toBeNull();
  });

  it("switches to the manual screen when the purge is refused", async () => {
    // Otherwise the user stays on « Passage à la dernière version… » waiting
    // for a reload that will never come — the failure the comment on
    // `getDerivedStateFromError` already describes.
    probeAnswers("refused");
    localStorage.removeItem("cave-eb-recovery-ts");
    await tapAndSettle();
    expect(screen.getByRole("button"), "no button: the manual screen is not displayed").toBeTruthy();
  });
});
