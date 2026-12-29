// Smoke tests for src/views/curator/PipesDetailView.tsx.

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent } from "@testing-library/react";
import { renderWithCtx } from "../viewTestUtils";
import { CuratorPipesDetailView } from "../../views/curator/PipesDetailView";

const pipe = {
  id: "1", brand: "Halvorsen", name: "Sherlock Holmes",
  shape: "Bent Billiard", courbure: "Courbée",
  length: "150", weight: "55",
  chamberDiameter: "22", chamberDepth: "40",
  bowlMaterial: "Bruyère", stemMaterial: "Ébonite", finish: "Sablée",
  filterType: "9mm",
  datePurchased: "2024", dateProduction: "2023",
  price: "180", seller: "Pipe Shop",
  description: "", notes: "Comfortable smoker",
  imageUrl: "",
  rating: 4, status: "active",
};

describe("PipesDetailView — visibility", () => {
  it("returns null when view !== 'pipes'", () => {
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "home",
      pipeDet: pipe,
    });
    expect(container.firstChild).toBeNull();
  });

  it("returns null when pipeDet is null", () => {
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: null,
    });
    expect(container.firstChild).toBeNull();
  });

  it("renders the pipe brand + name", () => {
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: pipe,
      data: { pipes: [pipe], sessions: [], tobaccos: [], accessories: [], wishlist: [] },
    });
    expect(container.textContent).toContain("Halvorsen");
    expect(container.textContent).toContain("Sherlock Holmes");
  });

  // REVERSED on the user's decision (29 Dec 2026): this case used to assert
  // " mm" whatever the setting. Like the length, the chamber is the user's own
  // number under the unit they chose — the value is never converted.
  it("chamber diameter and depth are rendered with the length unit", () => {
    const inches = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: pipe,
      data: { pipes: [pipe], sessions: [], tobaccos: [], accessories: [], wishlist: [] },
      lengthUnit: "in",
    });
    expect(inches.container.textContent).toMatch(/22 in/);
    expect(inches.container.textContent).toMatch(/40 in/);
    expect(inches.container.textContent).not.toMatch(/22 mm|40 mm/);
    inches.unmount();

    const mm = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: pipe,
      data: { pipes: [pipe], sessions: [], tobaccos: [], accessories: [], wishlist: [] },
      lengthUnit: "mm",
    });
    expect(mm.container.textContent).toMatch(/22 mm/);
    expect(mm.container.textContent).toMatch(/40 mm/);
  });
});

// The assertions used to sit inside `if (trash) { … }`, so a delete control
// that vanished turned into a PASS with zero assertions — including the
// `confirmSpy` half, which is the one asserting the trash replaced the confirm
// prompt.
//
// TWO buttons of this view carry `aria-label="btn_delete"`: the PIPE's, in the
// TopBar, and the maintenance entry's, inside MaintFormModal (which is a hard
// delete, no trash, no undo). A global `getAllByRole` search takes whichever
// comes first in the DOM, so with the fiche's own button gone the lookup would
// silently RETARGET onto the maintenance delete — the retargeting failure the
// TrashModal cases already paid for. The lookup is scoped to the TopBar and
// asserts it matched EXACTLY ONE control, so neither direction can pass by
// hitting the wrong button.
describe("PipesDetailView — delete", () => {
  // The trash button now soft-deletes directly (Trash + undo).
  // No more window.confirm gate — the 30-day Trash + 8 s undo toast
  // is the safety net.
  it("calls deletePipe immediately without a confirm prompt", () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const deletePipe = vi.fn();
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: pipe,
      data: { pipes: [pipe], sessions: [], tobaccos: [], accessories: [], wishlist: [] },
      deletePipe,
    });
    const bar = container.querySelector("[data-topbar]");
    expect(bar, "no TopBar on the pipe fiche").toBeTruthy();
    // `button, [role=button]` because the two controls that can answer to
    // `btn_delete` are NOT the same element: IconBtn renders a real <button>
    // (implicit role), MaintFormModal's delete is a PressCard carrying
    // role="button" as an attribute. Querying one of the two would silently
    // stop seeing the other.
    const trashes = Array.from(bar!.querySelectorAll("button, [role='button']")).filter(b =>
      /^btn_delete$|^Supprimer$/.test(b.getAttribute("aria-label") || ""));
    expect(trashes.length, "the pipe's own delete control is not exactly one TopBar button")
      .toBe(1);
    fireEvent.click(trashes[0]!);
    expect(confirmSpy, "a confirm prompt returned — the trash is the safety net")
      .not.toHaveBeenCalled();
    expect(deletePipe).toHaveBeenCalledWith("1");
    confirmSpy.mockRestore();
  });
});

// ── description + notes split ─────────────────────────────────
// Earlier PipesDetailView rendered `« {p.notes || p.description} »` so a
// pipe with BOTH fields filled silently lost its description. An earlier release splits
// them into two distinct sections so both are always visible.

describe("PipesDetailView — description + notes both render", () => {
  it("renders BOTH description and notes when both are present", () => {
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: {
        ...pipe,
        description: "Vintage Halvorsen System Standard, 1980s production",
        notes: "Smokes a touch wet — wipe the bowl after each session",
      },
    });
    const txt = container.textContent || "";
    expect(txt).toContain("Vintage Halvorsen System Standard");
    expect(txt).toContain("Smokes a touch wet");
  });

  it("renders only description when notes is empty", () => {
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: {
        ...pipe,
        description: "Vintage Halvorsen System Standard",
        notes: "",
      },
    });
    const txt = container.textContent || "";
    expect(txt).toContain("Vintage Halvorsen System Standard");
  });

  it("renders only notes when description is empty (preserves the original italic callout)", () => {
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: {
        ...pipe,
        description: "",
        notes: "Smokes a touch wet",
      },
    });
    const txt = container.textContent || "";
    expect(txt).toContain("Smokes a touch wet");
  });

  it("renders neither block when both are empty", () => {
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: { ...pipe, description: "", notes: "" },
    });
    const txt = container.textContent || "";
    // Neither description nor notes content appears (the SectionHead
    // "Description" label only renders when p.description is truthy).
    expect(txt).not.toContain("Vintage");
    expect(txt).not.toContain("Smokes a touch wet");
  });
});

// ── Finish spec row ──────────────────────────────────────────
// The specs block now surfaces the pipe finish (Lisse / Rustiquée /
// Sablée / Autre) via a SpecRow, translated through xl() + FINISHES_EN.

describe("PipesDetailView — finish spec row", () => {
  it("shows the finish value in the specs block", () => {
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: { ...pipe, finish: "Sablée" },
    });
    // The mock xl() returns the FR value as-is.
    expect((container.textContent || "")).toContain("Sablée");
  });

  it("omits the finish value when unset (empty string)", () => {
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: { ...pipe, finish: "" },
    });
    // The SpecRow renders the label but no Sablée/Lisse/etc. value.
    const txt = container.textContent || "";
    expect(txt).not.toContain("Sablée");
    expect(txt).not.toContain("Rustiquée");
  });
});

describe("PipesDetailView — maintenance log", () => {
  it("renders the Carnet section + add button", () => {
    const pd = { ...pipe, maintenance: [] };
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pd,
      data: { pipes: [pd], sessions: [], tobaccos: [], accessories: [], wishlist: [] },
    });
    expect(container.textContent).toContain("sec_maintenance");
    expect(container.textContent).toContain("maint_add");
  });

  it("lists existing entries with their kind badge, task pills + notes", () => {
    const pd = { ...pipe, maintenance: [{ id: 1, date: "2026-07-01", kind: "full", tasks: ["ream", "saltalcohol"], notes: "ramonage léger" }] };
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pd,
      data: { pipes: [pd], sessions: [], tobaccos: [], accessories: [], wishlist: [] },
    });
    expect(container.textContent).toContain("maint_kind_full"); // kind badge
    expect(container.textContent).toContain("maint_task_ream"); // task pill
    expect(container.textContent).toContain("maint_task_saltalcohol");
    expect(container.textContent).toContain("ramonage léger");
  });

  it("groups by year/month, expands the latest month, keeps older months collapsed + newest-first within", () => {
    // Deliberately out of order in storage; two same-day entries + an older month.
    const pd = { ...pipe, maintenance: [
      { id: 1000, date: "2026-06-10", kind: "light", tasks: [], notes: "juin" },
      { id: 3000, date: "2026-07-18", kind: "full", tasks: [], notes: "recent-pm" },
      { id: 2000, date: "2026-07-18", kind: "light", tasks: [], notes: "recent-am" },
    ] };
    const { container, getByText } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pd,
      data: { pipes: [pd], sessions: [], tobaccos: [], accessories: [], wishlist: [] },
    });
    const visibleNotes = () => Array.from(container.querySelectorAll("div"))
      .map((d) => (d.textContent || "").trim())
      .filter((tx) => /^(juin|recent-am|recent-pm)$/.test(tx));
    // Latest month (juillet) is expanded → its two entries show, newest-first
    // (same-day → higher id leads). The older month (juin) is collapsed → hidden.
    expect(visibleNotes()).toEqual(["recent-pm", "recent-am"]);
    // Expanding the older month (its short-month header, fr "Jun") reveals "juin".
    fireEvent.click(getByText("Jun")); // MONTHS_FR_SHORT[5]
    expect(visibleNotes()).toContain("juin");
  });

  it("date column sizes to content + never wraps (no overflow into the kind badge)", () => {
    // A fixed `width: 66` clipped nothing, so a long date (dd.mm.yyyy, worse
    // at the L text-size setting) overflowed onto the NETTOYAGE COMPLET badge.
    const pd = { ...pipe, maintenance: [{ id: 1, date: "2026-07-18", kind: "full", tasks: [], notes: "" }] };
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pd,
      data: { pipes: [pd], sessions: [], tobaccos: [], accessories: [], wishlist: [] },
    });
    const dateCell = Array.from(container.querySelectorAll("div")).find(
      (d) => /\d{2}\.\d{2}\.\d{4}/.test(d.textContent || "") && (d.textContent || "").trim().length < 12,
    ) as HTMLElement | undefined;
    expect(dateCell).toBeTruthy();
    expect(dateCell!.style.whiteSpace).toBe("nowrap");
    expect(dateCell!.style.width).toBe(""); // no fixed width → column grows with the date
    expect(dateCell!.style.minWidth).toBe("66px");
  });

  it("Add opens the modal and saving calls addMaintenance with today + default kind", () => {
    const addMaintenance = vi.fn();
    const pd = { ...pipe, maintenance: [] };
    const { container, getByText } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pd, addMaintenance,
      data: { pipes: [pd], sessions: [], tobaccos: [], accessories: [], wishlist: [] },
    });
    fireEvent.click(getByText("maint_add"));
    // Modal is open — the kind-field label is visible.
    expect(container.textContent).toContain("maint_kind_label");
    // The modal's primary action reads "btn_add" (distinct from the section's "maint_add").
    fireEvent.click(getByText("btn_add"));
    expect(addMaintenance).toHaveBeenCalledTimes(1);
    const call = addMaintenance.mock.calls[0]!;
    expect(String(call[0])).toBe("1");
    expect(call[1].kind).toBe("light");   // default kind
    expect(call[1].tasks).toEqual([]);
    expect(call[1].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("PipesDetailView — maintenance reminder", () => {
  it("shows the maintenance-due Notice when the pipe is overdue", () => {
    const pd = { ...pipe, maintenance: [] };
    const sessions = Array.from({ length: 10 }, (_, i) => ({ id: i, pipeId: pipe.id, date: "2026-06-01" }));
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pd,
      data: { pipes: [pd], sessions, tobaccos: [], accessories: [], wishlist: [] },
    });
    expect(container.textContent).toContain("maint_never"); // 10 sessions, never cleaned
  });

  it("does not show the Notice below the threshold", () => {
    const pd = { ...pipe, maintenance: [] };
    const sessions = Array.from({ length: 3 }, (_, i) => ({ id: i, pipeId: pipe.id, date: "2026-06-01" }));
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pd,
      data: { pipes: [pd], sessions, tobaccos: [], accessories: [], wishlist: [] },
    });
    expect(container.textContent).not.toContain("maint_never");
    expect(container.textContent).not.toContain("maint_since");
  });

  it("only an ACTIVE pipe reads as due — an unexpected status is not active", () => {
    // The `active` test is kept at the CALL SITE, ahead of the helper, and
    // this is the case that shows why: `isPipeMaintenanceDue` excludes
    // `finished`, whereas this view requires `active`, so the two verdicts
    // differ for any THIRD value — which a hand-edited backup can carry.
    //
    // The fixture deliberately does NOT use `status: "finished"`. That probe
    // was tried and stayed GREEN: the helper's own guard absorbs it, so such
    // a case would have asserted the helper rather than the call site.
    const pd = { ...pipe, status: "retired", maintenance: [] };
    const sessions = Array.from({ length: 40 }, (_, i) => ({ id: i, pipeId: pipe.id, date: "2026-06-01" }));
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pd,
      data: { pipes: [pd], sessions, tobaccos: [], accessories: [], wishlist: [] },
    });
    expect(container.textContent).not.toContain("maint_never");
  });

  it("honours the user's threshold rather than a hardcoded 5", () => {
    const pd = { ...pipe, maintenance: [] };
    const sessions = Array.from({ length: 3 }, (_, i) => ({ id: i, pipeId: pipe.id, date: "2026-06-01" }));
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pd,
      data: { pipes: [pd], sessions, tobaccos: [], accessories: [], wishlist: [] },
      maintReminderThreshold: 2,
    });
    expect(container.textContent).toContain("maint_never");
  });

  it("reads the DUE verdict from the shared helper, not from its own copy of the rule", () => {
    // Source-level on purpose. This view carried `maintInfo.sessionsSince >=
    // maintThreshold` inline — behaviourally identical to the helper, which is
    // exactly why no rendering test can tell the two apart, and exactly how
    // `isPipeMaintenanceDue` came to have no production consumer at all while
    // a second copy of its rule shipped. What is guaranteed here is that there
    // is ONE implementation, so a future change to the rule reaches every
    // surface. Comments are blanked first — this repo has been bitten three
    // times by a check satisfied by the comment explaining the fix.
    const src = readFileSync(
      resolve(__dirname, "../../views/curator/PipesDetailView.tsx"), "utf8",
    ).replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
     .replace(/\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, " "));
    expect(src, "the due verdict must come from isPipeMaintenanceDue")
      .toContain("isPipeMaintenanceDue(");
    expect(src, "no local re-derivation of the threshold comparison")
      .not.toMatch(/sessionsSince\s*>=/);
  });
});

// tapping a "Top tabacs fumés ici" row must open the tobacco
// fiche (mirror of the tobacco-detail top-pipes fix — was an inert div).
describe("PipesDetailView — top-tobaccos row navigates to the tobacco", () => {
  const tob = { id: "5", brand: "Brackwater", name: "Duskfall", category: "Anglais", lots: [] };
  const sessions = [
    { id: 1, tobaccoId: "5", pipeId: "1", weightG: "3" },
    { id: 2, tobaccoId: "5", pipeId: "1", weightG: "3" },
  ];

  it("clicking a top-tobacco row cross-opens the tobacco fiche", () => {
    const crossOpenDetail = vi.fn();
    const { getByText } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: pipe,
      data: { pipes: [pipe], tobaccos: [tob], accessories: [], wishlist: [], sessions },
      crossOpenDetail,
    });
    const row = getByText("Duskfall").closest("button") || getByText("Duskfall").closest("[role='button']");
    expect(row).not.toBeNull();
    fireEvent.click(row as HTMLElement);
    expect(crossOpenDetail).toHaveBeenCalledWith({ view: "inv", kind: "tobacco", obj: tob });
  });
});

// tapping a "Familles fumées" bar opens the tobacco inventory
// filtered to that category (was an inert div). navToInvFiltered
// now owns the state clearing + back-origin recording, so the handler only
// calls it (no separate setPipeDet(null)).
describe("PipesDetailView — family bar filters the tobacco inventory", () => {
  const tobA = { id: "9", brand: "Pellworm", name: "Vanilla", category: "Aromatique", lots: [] };
  const sessions = [
    { id: 1, tobaccoId: "9", pipeId: "1", weightG: "3" },
    { id: 2, tobaccoId: "9", pipeId: "1", weightG: "3" },
    { id: 3, tobaccoId: "9", pipeId: "1", weightG: "3" },
  ];

  it("clicking a family bar calls navToInvFiltered(category)", () => {
    const navToInvFiltered = vi.fn();
    const { getAllByRole } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes",
      pipeDet: pipe,
      data: { pipes: [pipe], tobaccos: [tobA], accessories: [], wishlist: [], sessions },
      navToInvFiltered,
    });
    const famRow = getAllByRole("button").find(b => /Aromatique/.test(b.textContent || ""));
    expect(famRow).toBeTruthy();
    fireEvent.click(famRow!);
    expect(navToInvFiltered).toHaveBeenCalledWith("Aromatique", null);
  });
});

// The additional-photos gallery (loaded on demand). Renders one
// tappable thumbnail per photo key; tapping opens the lightbox.
describe("PipesDetailView — additional photos gallery", () => {
  it("renders a thumbnail per photo and opens the lightbox on tap", () => {
    const setLightbox = vi.fn();
    const withPhotos = { ...pipe, photos: ["local-photo-a", "local-photo-b"] };
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: withPhotos, setLightbox,
      data: { pipes: [withPhotos], tobaccos: [], accessories: [], wishlist: [], sessions: [] },
    });
    const thumbs = Array.from(container.querySelectorAll("button"))
      // was the hardcoded "Photo"; now t("lbl_image") (mockT → key).
      .filter((b) => (b.getAttribute("aria-label") || "") === "lbl_image");
    expect(thumbs.length).toBe(2);
    fireEvent.click(thumbs[0]!);
    expect(setLightbox).toHaveBeenCalledWith("local-photo-a");
  });

  it("renders no gallery when the pipe has no extra photos", () => {
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pipe,
      data: { pipes: [pipe], tobaccos: [], accessories: [], wishlist: [], sessions: [] },
    });
    const thumbs = Array.from(container.querySelectorAll("button"))
      // was the hardcoded "Photo"; now t("lbl_image") (mockT → key).
      .filter((b) => (b.getAttribute("aria-label") || "") === "lbl_image");
    expect(thumbs.length).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────
// The HERO photo must be a real control.
//
// It was a bare `<div onClick>`: no role, no tabIndex, no key handler. The small
// extra-photo thumbnails one scroll below have always been real <button>s, so a
// keyboard or switch user could open every SMALL photo and not the big one, and
// a screen reader was never told the hero was actionable. Three fiches shared
// the defect (pipe / accessory / tobacco).
//
// jest-axe has no rule for `div[onClick]`, which is exactly how this survived a
// hand a11y audit — hence an explicit test.
// ─────────────────────────────────────────────────────────────
describe("PipesDetailView — hero photo is keyboard-operable", () => {
  const withPhoto = { ...pipe, imageUrl: "local-photo-hero" };

  it("exposes the hero as a focusable button and opens the lightbox with Enter", () => {
    const setLightbox = vi.fn();
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: withPhoto, setLightbox,
      data: { pipes: [withPhoto], tobaccos: [], accessories: [], wishlist: [], sessions: [] },
    });
    const hero = Array.from(container.querySelectorAll('[role="button"]'))
      .find((el) => (el as HTMLElement).style.height === "220px");
    expect(hero, "the 220px hero should be a role=button").toBeTruthy();
    expect(hero!.getAttribute("tabindex")).toBe("0");
    // Keyboard activation — the whole point of the fix.
    fireEvent.keyDown(hero!, { key: "Enter" });
    expect(setLightbox).toHaveBeenCalledWith("local-photo-hero");
  });

  it("stays inert (not a button) when the pipe has no photo", () => {
    const setLightbox = vi.fn();
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: { ...pipe, imageUrl: "" }, setLightbox,
      data: { pipes: [pipe], tobaccos: [], accessories: [], wishlist: [], sessions: [] },
    });
    const hero = Array.from(container.querySelectorAll("*"))
      .find((el) => (el as HTMLElement).style && (el as HTMLElement).style.height === "220px");
    expect(hero, "the hero placeholder still renders").toBeTruthy();
    expect(hero!.getAttribute("role"), "no photo → not a button").toBeNull();
  });
});

// THE MAINTENANCE MODAL MUST REPORT ITSELF, AND THE ASSERTION THAT CLAIMED TO
// GUARANTEE IT WAS HOLLOW.
//
// `maintForm` is LOCAL state of this view, which App cannot see, so the modal
// declares itself via `ctx.setMaintFormOpen` — and that is what brings it into
// `deferAutoUpdate`, the only barrier between an input in progress and a
// reload. A « data-only » release applies silently the next time the app goes
// to the background: without this signal, a half-written maintenance note
// disappears with nothing having announced it.
//
// `deferAutoUpdate.test.ts` locked this with `expect(PIPES).toContain(
// "setMaintFormOpen")` — a string search over the whole file. The string
// survives in the declaration (`const setMaintFormOpen = ctx.setMaintFormOpen`)
// and in the cleanup, so that, PROBED, deleting the call that REPORTS the
// opening leaves all 17 cases green. Only the cleanup was really covered (by a
// regex, that one not hollow).
//
// This block therefore drives the REAL component: opening reports `true`;
// leaving the record reports `false` — otherwise the modal would block every
// update for the rest of the session, which is the opposite defect and just as
// silent.
describe("PipesDetailView — the maintenance modal reports itself", () => {
  const ctxFor = (setMaintFormOpen: (v: boolean) => void) => ({
    view: "pipes",
    pipeDet: pipe,
    data: { pipes: [pipe], tobaccos: [], sessions: [], accessories: [], wishlist: [] },
    setMaintFormOpen,
  });

  it("opening it reports true", () => {
    const spy = vi.fn();
    const { getByText } = renderWithCtx(<CuratorPipesDetailView />, ctxFor(spy) as any);
    // On mount the view already reports the CLOSED state; it is the `true`
    // call that carries the guarantee.
    expect(spy).toHaveBeenCalledWith(false);
    spy.mockClear();
    fireEvent.click(getByText("maint_add"));
    expect(spy).toHaveBeenCalledWith(true);
  });

  it("unmounting the view resets it to false", () => {
    // Nothing resets `maintForm` when leaving the record — the invariant
    // forbids `nav()` from touching form state — so without this cleanup the
    // modal would stay "open" as far as App is concerned while it has left the
    // screen, and would block every update, invisibly.
    const spy = vi.fn();
    const { getByText, unmount } = renderWithCtx(<CuratorPipesDetailView />, ctxFor(spy) as any);
    fireEvent.click(getByText("maint_add"));
    spy.mockClear();
    unmount();
    expect(spy).toHaveBeenCalledWith(false);
  });
});

// THE MAINTENANCE LOG — two mutation survivors, and the second one carries the
// app's only HARD delete.
//
// `maintenanceUndo.test.tsx` exercises the context wiring
// (`removeMaintenance` is indeed the undo-wrapped variant) and never the
// ARGUMENT the button passes to it. Yet a maintenance entry has neither
// `deletedAt` nor a trash: erasing the wrong one loses its free-text notes for
// good, with an undo toast that will restore… the wrong cellar.
//
// Swapping `addMaintenance`/`updateMaintenance` has the same shape as the one
// in the three forms: correcting an entry would DUPLICATE it, which on top of
// that skews the reminder counter — the log counts cleanings since the last
// one, so two entries for a single cleaning reset the counter twice.
describe("PipesDetailView — the maintenance log writes to the right place", () => {
  // ALWAYS SEARCH IN THE MODAL, NEVER IN THE PAGE. Two buttons carry
  // `aria-label="btn_delete"` here: the PIPE's, in the top bar, and the
  // maintenance entry's. A global search takes the first one — so a case that
  // believes it exercises deleting an entry actually exercises deleting the
  // pipe, and stays green for the wrong reason. Same lesson as the one already
  // recorded for `CompareModal`: when driving a modal, scope to
  // `role="dialog"` or you measure the page behind it.
  const inDialog = (getByRole: any, pick: (b: HTMLElement) => boolean): HTMLElement => {
    const dlg = getByRole("dialog") as HTMLElement;
    const hits = (Array.from(dlg.querySelectorAll("[role='button'], button")) as HTMLElement[]).filter(pick);
    expect(hits.length, "control not found in the modal").toBeGreaterThan(0);
    return hits[0]!;
  };

  const entry = { id: "M1", date: "2026-05-02", kind: "full", tasks: ["swab"], notes: "Alcool et sel" };
  const pipeWithLog = { ...pipe, maintenance: [entry] };

  // The log is grouped by year then by month, and EVERYTHING is collapsed by
  // default (`collapsedMaint?.[key] !== false`). So the rows are not in the
  // DOM until expanded: the seed opens the groups, otherwise the test "cannot
  // find the row" and that is not what it measures.
  const openGroups = { "y:2026": false, "m:2026-05": false, "m:2026-06": false };

  const openLog = (over: any) => renderWithCtx(<CuratorPipesDetailView />, {
    view: "pipes",
    pipeDet: pipeWithLog,
    data: { pipes: [pipeWithLog], tobaccos: [], sessions: [], accessories: [], wishlist: [] },
    setMaintFormOpen: () => {},
    collapsedMaint: openGroups,
    ...over,
  } as any);

  it("correcting an entry calls updateMaintenance, never addMaintenance", () => {
    const add = vi.fn(); const upd = vi.fn();
    const { getByText, getByRole } = openLog({ addMaintenance: add, updateMaintenance: upd });
    // Open the existing entry by its NOTES, not by its date: the date format
    // depends on a user setting (`dateFormat`), so hooking onto it would turn
    // this case red at the next preference change — a detail that is not its
    // subject. The click bubbles up to the row's button.
    fireEvent.click(getByText("Alcool et sel"));
    fireEvent.click(inDialog(getByRole, (b) => (b.textContent || "").includes("btn_save")));
    expect(upd).toHaveBeenCalledTimes(1);
    // The target's identity matters as much as the choice of function.
    expect(upd.mock.calls[0]![0]).toBe(pipe.id);
    expect(upd.mock.calls[0]![1]).toBe("M1");
    expect(add).not.toHaveBeenCalled();
  });

  it("adding an entry calls addMaintenance, never updateMaintenance", () => {
    const add = vi.fn(); const upd = vi.fn();
    const { getByText, getByRole } = openLog({ addMaintenance: add, updateMaintenance: upd });
    fireEvent.click(getByText("maint_add"));
    fireEvent.click(inDialog(getByRole, (b) => (b.textContent || "").includes("btn_add")));
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]![0]).toBe(pipe.id);
    expect(upd).not.toHaveBeenCalled();
  });

  it("delete targets the OPEN entry, not another one", () => {
    // Two entries, and we open the SECOND: with only one, a wrong target would
    // be indistinguishable from the right one — that is the equivalent-mutant
    // shape that makes you believe in coverage you do not have.
    const second = { id: "M2", date: "2026-06-11", kind: "light", tasks: [], notes: "Deuxième passage" };
    const twoEntries = { ...pipe, maintenance: [entry, second] };
    const rm = vi.fn();
    const { getByText, getByRole } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: twoEntries,
      data: { pipes: [twoEntries], tobaccos: [], sessions: [], accessories: [], wishlist: [] },
      setMaintFormOpen: () => {}, removeMaintenance: rm, collapsedMaint: openGroups,
    } as any);
    fireEvent.click(getByText("Deuxième passage"));
    fireEvent.click(inDialog(getByRole, (b) => b.getAttribute("aria-label") === "btn_delete"));
    expect(rm).toHaveBeenCalledTimes(1);
    expect(rm.mock.calls[0]![1]).toBe("M2");
  });
});
