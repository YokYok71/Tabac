// CuratorDocPageView — smoke tests. The extraction logic itself is
// covered by docPage.test.ts; here we assert the view wiring (visibility
// per view key, title, loading).
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { AppCtx } from "../../AppContext.tsx";
import { CuratorDocPageView, DOC_PAGES } from "../../views/curator/DocPageView.tsx";

function renderWith(ctx: any) {
  return render(
    <AppCtx.Provider value={ctx}>
      <CuratorDocPageView />
    </AppCtx.Provider>
  );
}

const baseCtx = {
  lang: "fr",
  t: (k: string) => k,
  nav: () => {},
};

describe("CuratorDocPageView — visibility", () => {
  it("returns null for a view that isn't a doc page", () => {
    const { container } = renderWith({ ...baseCtx, view: "home" });
    expect(container.firstChild).toBeNull();
  });

  it("registers changelog, privacy and licenses", () => {
    expect(Object.keys(DOC_PAGES).sort()).toEqual(["changelog", "licenses", "privacy"]);
  });
});

describe("CuratorDocPageView — per-page render", () => {
  for (const key of ["changelog", "privacy", "licenses"]) {
    it(`renders the ${key} title + loading state while its html is fetched`, () => {
      renderWith({ ...baseCtx, view: key });
      // title uses the page's titleKey; our t() echoes the key back
      expect(screen.getByText(DOC_PAGES[key]!.titleKey)).toBeInTheDocument();
      expect(screen.getByText(/lbl_loading_dots|Chargement/i)).toBeInTheDocument();
    });
  }
});

// ── BACK MUST PREFER closeDocPage ───────────────────────────────────────────
// A doc page opened FROM Settings must return there: `openDocFromSettings`
// stores the underlying view in `settingsReturnRef` and `closeDocPage` reopens
// Settings on top of it. The fallback to `nav("home")` exists only for the
// doors that have NO Settings behind them — the Home footer, the terms
// door.
//
// Probed: replacing the whole handler with `nav("home")` left 1053 cases
// green, and the Back button took the user to Home instead of the screen they
// came from. A check that is not broken, only unfaithful.
describe("CuratorDocPageView — going back", () => {
  it("calls closeDocPage when it exists, and NOT nav", () => {
    const calls: string[] = [];
    const { container } = renderWith({
      ...baseCtx, view: "privacy",
      nav: (v: string) => calls.push("nav:" + v),
      closeDocPage: () => calls.push("close"),
    });
    const back = container.querySelector('[aria-label="btn_back"]') as HTMLElement | null;
    expect(back, "the Back button disappeared from the bar").toBeTruthy();
    back!.click();
    expect(calls, "going back navigated instead of handing control back to Settings").toEqual(["close"]);
  });

  it("falls back to nav('home') when no Settings is behind it", () => {
    // The converse: without this case, a handler that NEVER called `nav`
    // would pass as correct and the Home footer would lead to a
    // dead end.
    const calls: string[] = [];
    const { container } = renderWith({
      ...baseCtx, view: "privacy", nav: (v: string) => calls.push("nav:" + v),
    });
    (container.querySelector('[aria-label="btn_back"]') as HTMLElement).click();
    expect(calls).toEqual(["nav:home"]);
  });
});
