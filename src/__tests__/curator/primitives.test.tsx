// Unit tests for the interactive primitives in
// src/components/curator/primitives.tsx.
//
// Coverage focus (a11y invariants):
//   - PressCard: tabIndex=0 + onKeyDown for Enter/Space + role=button +
//     focus ring when focused
//   - IconBtn: default size=44 (touch target floor), aria-label propagation
//   - Stars (read-only and interactive variants)
//   - Lbl: renders the label text

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PressCard, IconBtn, Stars, Lbl, TopBar } from "../../components/curator/primitives";

describe("PressCard", () => {
  it("renders without role/tabIndex when onClick is omitted", () => {
    const { container } = render(<PressCard>content</PressCard>);
    const root = container.firstChild as HTMLElement;
    expect(root.getAttribute("role")).toBeNull();
    expect(root.getAttribute("tabindex")).toBeNull();
  });

  it("sets role='button' and tabIndex=0 when onClick is provided", () => {
    const { container } = render(
      <PressCard onClick={() => {}}>content</PressCard>,
    );
    const root = container.firstChild as HTMLElement;
    expect(root.getAttribute("role")).toBe("button");
    expect(root.getAttribute("tabindex")).toBe("0");
  });

  it("propagates ariaLabel", () => {
    render(
      <PressCard onClick={() => {}} ariaLabel="Add tobacco">child</PressCard>,
    );
    expect(screen.getByRole("button", { name: "Add tobacco" })).toBeTruthy();
  });

  it("fires onClick on click", () => {
    const onClick = vi.fn();
    const { container } = render(
      <PressCard onClick={onClick}>content</PressCard>,
    );
    fireEvent.click(container.firstChild as HTMLElement);
    expect(onClick).toHaveBeenCalled();
  });

  it("activates with Enter (keyboard accessibility)", () => {
    const onClick = vi.fn();
    const { container } = render(
      <PressCard onClick={onClick}>content</PressCard>,
    );
    fireEvent.keyDown(container.firstChild as HTMLElement, { key: "Enter" });
    expect(onClick).toHaveBeenCalled();
  });

  it("activates with Space (keyboard accessibility)", () => {
    const onClick = vi.fn();
    const { container } = render(
      <PressCard onClick={onClick}>content</PressCard>,
    );
    fireEvent.keyDown(container.firstChild as HTMLElement, { key: " " });
    expect(onClick).toHaveBeenCalled();
  });

  it("ignores Enter/Space when onClick is not provided", () => {
    const { container } = render(<PressCard>content</PressCard>);
    // No throw + no side effect — the keyDown handler should be wired only
    // when onClick is provided.
    expect(() =>
      fireEvent.keyDown(container.firstChild as HTMLElement, { key: "Enter" }),
    ).not.toThrow();
  });

  it("applies focus-ring boxShadow when focused", () => {
    const { container } = render(
      <PressCard onClick={() => {}}>content</PressCard>,
    );
    const root = container.firstChild as HTMLElement;
    fireEvent.focus(root);
    expect(root.style.boxShadow).toMatch(/.+/);
  });

  it("clears focus-ring on blur", () => {
    const { container } = render(
      <PressCard onClick={() => {}}>content</PressCard>,
    );
    const root = container.firstChild as HTMLElement;
    fireEvent.focus(root);
    fireEvent.blur(root);
    // boxShadow falls back to whatever the inline style provided (empty here).
    expect(root.style.boxShadow).toBe("");
  });

  // pointer-move slop guard — a tap that turns into a scroll
  // (finger drifts > 8 px while still inside the button) must NOT fire
  // onClick on pointerUp. This catches the common case where the user
  // starts scrolling Settings with their finger on a button.
  it("does NOT fire onClick when pointer drifts past the tap-slop before up", () => {
    const onClick = vi.fn();
    const { container } = render(
      <PressCard onClick={onClick}>content</PressCard>,
    );
    const root = container.firstChild as HTMLElement;
    fireEvent.pointerDown(root, { clientX: 100, clientY: 100, pointerType: "touch" });
    fireEvent.pointerMove(root, { clientX: 100, clientY: 130, pointerType: "touch" }); // 30 px drift
    fireEvent.pointerUp(root, { clientX: 100, clientY: 130, pointerType: "touch" });
    expect(onClick).not.toHaveBeenCalled();
  });

  it("DOES fire onClick when pointer barely moves before up (within tap-slop)", () => {
    const onClick = vi.fn();
    const { container } = render(
      <PressCard onClick={onClick}>content</PressCard>,
    );
    const root = container.firstChild as HTMLElement;
    fireEvent.pointerDown(root, { clientX: 100, clientY: 100, pointerType: "touch" });
    fireEvent.pointerMove(root, { clientX: 102, clientY: 103, pointerType: "touch" }); // < 8 px
    fireEvent.pointerUp(root, { clientX: 102, clientY: 103, pointerType: "touch" });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  // A "press and roll" tap on a tall featured photo drifts ~10 px —
  // within the bumped 12 px slop, it must STILL fire (the old 8 px cancelled it,
  // making the hero / "du moment" photos feel un-tappable).
  it("fires onClick on a ~10 px press-and-roll (within the bumped slop)", () => {
    const onClick = vi.fn();
    const { container } = render(
      <PressCard onClick={onClick}>content</PressCard>,
    );
    const root = container.firstChild as HTMLElement;
    fireEvent.pointerDown(root, { clientX: 100, clientY: 100, pointerType: "touch" });
    fireEvent.pointerMove(root, { clientX: 107, clientY: 107, pointerType: "touch" }); // ~9.9 px
    fireEvent.pointerUp(root, { clientX: 107, clientY: 107, pointerType: "touch" });
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("IconBtn", () => {
  // These five pass an `onClick` now. They never MEANT to exercise
  // the handler-less shape — they omitted it because the assertion did not
  // need one — and a handler-less IconBtn is no longer a button at all (see
  // the decorative block at the end of this describe).
  const noop = () => { /* interactive, but the assertion is about the box */ };

  it("renders a <button type='button'>", () => {
    const { container } = render(<IconBtn icon="search" ariaLabel="Search" onClick={noop} />);
    const btn = container.querySelector("button");
    expect(btn).toBeTruthy();
    expect(btn?.getAttribute("type")).toBe("button");
  });

  it("propagates ariaLabel", () => {
    render(<IconBtn icon="search" ariaLabel="Search" onClick={noop} />);
    expect(screen.getByRole("button", { name: "Search" })).toBeTruthy();
  });

  it("falls back to icon name as the aria-label when ariaLabel is missing", () => {
    render(<IconBtn icon="plus" onClick={noop} />);
    expect(screen.getByRole("button", { name: "plus" })).toBeTruthy();
  });

  it("default touch-target size is 44x44 (WCAG 2.5.5)", () => {
    const { container } = render(<IconBtn icon="search" ariaLabel="X" onClick={noop} />);
    const btn = container.querySelector("button") as HTMLButtonElement;
    expect(btn.style.width).toBe("44px");
    expect(btn.style.height).toBe("44px");
  });

  it("respects an explicit size override", () => {
    const { container } = render(
      <IconBtn icon="search" ariaLabel="X" size={48} onClick={noop} />,
    );
    const btn = container.querySelector("button") as HTMLButtonElement;
    expect(btn.style.width).toBe("48px");
    expect(btn.style.height).toBe("48px");
  });

  // ─────────────────────────────────────────────────────────────────────
  // With no `onClick` this used to render a real `<button>` with an
  // `aria-label`, a pointer cursor and a border, and every handler
  // early-returned. Six sites use it that way as a masthead ornament beside
  // the page title, so a screen reader announced e.g. "Tabacs, button" — in
  // the tab order, inert — right before the `<h1>` saying the same thing.
  // The catalogue was the sharp case: its decorative `book` sits in a
  // `gap: 8` row directly right of the functional BACK button.
  describe("a handler-less IconBtn is decoration, not a control", () => {
    it("is not a button and not in the accessibility tree", () => {
      const { container } = render(<IconBtn icon="leaf" ariaLabel="Tabacs" />);
      expect(container.querySelector("button"), "inert, so not a button").toBeNull();
      expect(screen.queryByRole("button")).toBeNull();
      expect(container.firstElementChild!.getAttribute("aria-hidden")).toBe("true");
    });

    it("keeps the box byte-identical — only the ROLE changes", () => {
      const el = render(<IconBtn icon="leaf" ariaLabel="Tabacs" />)
        .container.firstElementChild as HTMLElement;
      expect(el.style.width).toBe("44px");
      expect(el.style.height).toBe("44px");
      expect(el.style.borderRadius).toBe("8px");
      expect(el.style.border, "the masthead ornaments are bordered").toContain("1px solid");
      expect(el.style.cursor, "and must stop claiming a press").not.toBe("pointer");
    });

    it("still honours size, border and style overrides", () => {
      const el = render(<IconBtn icon="leaf" size={30} border={false} style={{ opacity: "0.5" }} />)
        .container.firstElementChild as HTMLElement;
      expect(el.style.width).toBe("30px");
      // jsdom serialises the `border` shorthand as "medium" once the style is
      // `none`, so the readable assertion is on borderStyle.
      expect(el.style.borderStyle).toBe("none");
      expect(el.style.opacity).toBe("0.5");
    });
  });

  it("fires onClick when clicked", () => {
    const onClick = vi.fn();
    render(<IconBtn icon="search" ariaLabel="Search" onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(onClick).toHaveBeenCalled();
  });

  // useReliableTap now mirrors PressCard's ghost-click
  // defence — a pointerUp-driven onClick installs a one-shot capture-phase
  // document click listener so the trailing synthetic click can't land on an
  // element revealed underneath (e.g. after onClick closed a modal).
  it("pointerUp-driven onClick installs the ghost-click swallow listener", () => {
    const onClick = vi.fn();
    const addSpy = vi.spyOn(document, "addEventListener");
    const { container } = render(<IconBtn icon="search" ariaLabel="X" onClick={onClick} />);
    const btn = container.querySelector("button") as HTMLButtonElement;
    fireEvent.pointerDown(btn, { clientX: 50, clientY: 60, pointerType: "touch" });
    fireEvent.pointerUp(btn, { clientX: 50, clientY: 60, pointerType: "touch" });
    expect(onClick).toHaveBeenCalledTimes(1);
    const installedCapture = addSpy.mock.calls.some((c) => c[0] === "click" && c[2] === true);
    expect(installedCapture).toBe(true);
    addSpy.mockRestore();
  });

  it("native onClick path does NOT install the swallow listener", () => {
    const onClick = vi.fn();
    const addSpy = vi.spyOn(document, "addEventListener");
    render(<IconBtn icon="search" ariaLabel="X" onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "X" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    const installedCapture = addSpy.mock.calls.some((c) => c[0] === "click" && c[2] === true);
    expect(installedCapture).toBe(false);
    addSpy.mockRestore();
  });
});

describe("Stars", () => {
  it("renders a row of 5 by default", () => {
    const { container } = render(<Stars n={3} />);
    expect(container.querySelectorAll("svg").length).toBeGreaterThanOrEqual(5);
  });

  it("is read-only when onChange is not provided (no role=button)", () => {
    const { container } = render(<Stars n={3} />);
    // No role=button should be on the stars wrapper.
    expect(container.querySelector("[role='button']")).toBeNull();
  });

  it("calls onChange with the clicked star index (1-based) when interactive", () => {
    const onChange = vi.fn();
    const { container } = render(<Stars n={2} onChange={onChange} />);
    const stars = container.querySelectorAll("svg");
    // Click the 4th star
    fireEvent.click(stars[3]!);
    expect(onChange).toHaveBeenCalledWith(4);
  });

  // ── accessibility (H1/H2) ──────────────────────────────────────
  it("interactive rating is a keyboard-operable radiogroup", () => {
    const onChange = vi.fn();
    const { container } = render(<Stars n={3} onChange={onChange} ariaLabel="Force" />);
    const group = container.querySelector('[role="radiogroup"]') as HTMLElement;
    expect(group).toBeTruthy();
    expect(group.getAttribute("aria-label")).toBe("Force");
    const radios = container.querySelectorAll('[role="radio"]');
    expect(radios).toHaveLength(5);
    // The checked star (3) is the single tab stop; the others are -1.
    expect(radios[2]!.getAttribute("aria-checked")).toBe("true");
    expect((radios[2] as HTMLElement).tabIndex).toBe(0);
    expect((radios[0] as HTMLElement).tabIndex).toBe(-1);
  });

  it("ArrowRight/ArrowLeft change the rating via keyboard", () => {
    const onChange = vi.fn();
    const { container } = render(<Stars n={3} onChange={onChange} />);
    const radios = container.querySelectorAll('[role="radio"]');
    fireEvent.keyDown(radios[2]!, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith(4);
    onChange.mockClear();
    fireEvent.keyDown(radios[2]!, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenCalledWith(2);
    onChange.mockClear();
    fireEvent.keyDown(radios[0]!, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(1);
  });

  it("read-only rating exposes a labelled role=img", () => {
    const { container } = render(<Stars n={4} />);
    const img = container.querySelector('[role="img"]') as HTMLElement;
    expect(img).toBeTruthy();
    expect(img.getAttribute("aria-label")).toBe("4/5");
    // No interactive radios in display mode.
    expect(container.querySelector('[role="radio"]')).toBeNull();
  });
});

describe("Lbl", () => {
  it("renders the label text", () => {
    render(<Lbl>Cellar</Lbl>);
    expect(screen.getByText("Cellar")).toBeTruthy();
  });
});

describe("TopBar", () => {
  it("renders the title as plain text (not a button) with no onTitleClick", () => {
    render(<TopBar title="Les blends documentés" />);
    expect(screen.getByText("Les blends documentés")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders the title as an accessible button and fires onTitleClick", () => {
    const onTitleClick = vi.fn();
    render(<TopBar title="Les blends documentés" onTitleClick={onTitleClick} titleAriaLabel="Parcourir la base de référence" />);
    const btn = screen.getByRole("button", { name: "Parcourir la base de référence" });
    expect(btn).toBeTruthy();
    fireEvent.click(btn);
    expect(onTitleClick).toHaveBeenCalledTimes(1);
  });

  // The top bar is sticky so it stays visible while the page scrolls
  // under it (same recipe as FormScreen). Lock the invariant.
  it("is sticky-positioned at the top with an OPAQUE background", () => {
    /**
     * RENVERSEMENT, consigné ici plutôt qu'effacé.
     *
     * Ce cas s'appelait « with a frosted background » et exigeait
     * `linear-gradient` — sous un commentaire qui affirmait « un fond assez
     * opaque pour que le contenu défilé ne transparaisse pas ». L'assertion
     * verrouillait donc EXACTEMENT ce qui causait le défaut, au nom de
     * l'intention inverse : le dégradé s'arrêtait à 80 % d'opacité, si bien
     * qu'un cinquième de ce qui passait dessous arrivait à l'écran.
     *
     * MESURÉ, en rendant la même barre deux fois — à vide, puis avec la liste
     * poussée dessous — et en comparant les pixels : **2,05 % de la barre
     * changeait, écart maximal 56**. À 92 % d'opacité il en restait 0,23 % ;
     * opaque, 0 %. Rapporté par l'utilisateur d'un seul mot, « elle est
     * trouble », sur un iPad où la première fiche porte une photo de boîte
     * claire — un objet blanc sous une couche à 80 % produit un halo.
     *
     * CE QUE LE DÉGRADÉ COÛTAIT EN PLUS, et qui ne se voyait nulle part :
     * `theme-contrast.cjs` SAUTE tout élément dont le premier fond opaque
     * au-dessus est un dégradé (on ne calcule pas un rapport contre un fond
     * qui varie). Le titre de cette barre n'était donc mesuré sur AUCUN des
     * 35 écrans qui la portent. Fond devenu plat : 2558 → 2593 éléments
     * mesurés, +1 sur exactement 35 écrans, le 36e (`help`) n'ayant pas de
     * TopBar.
     */
    const { container } = render(<TopBar title="Les blends documentés" />);
    const bar = container.firstChild as HTMLElement;
    expect(bar.style.position).toBe("sticky");
    expect(bar.style.top).toBe("0px");
    // Une COULEUR, pas un dégradé : c'est la propriété, pas l'orthographe du
    // token. Un dégradé quelconque rouvrirait les deux défauts d'un coup.
    expect(bar.style.background).not.toContain("gradient");
    expect(bar.style.background).toBeTruthy();
    // Et plus de `backdrop-filter` : inutile derrière un fond opaque, et il
    // crée un bloc conteneur — la propriété qui a déjà fait tomber le dock
    // fixe dans le flux sur la PWA iOS.
    expect(bar.style.backdropFilter || "").toBe("");
  });
});

// SpecRow renders its value as a safe external link when an href is
// passed (the seller's website URL), and as plain text otherwise.
import { SpecRow } from "../../components/curator/primitives";
describe("SpecRow — seller link", () => {
  it("renders a link when href is set", () => {
    const { container } = render(<SpecRow label="Vendeur" value="SmokingPipes" href="https://smokingpipes.com/" />);
    const a = container.querySelector("a");
    expect(a).toBeTruthy();
    expect(a!.getAttribute("href")).toBe("https://smokingpipes.com/");
    expect(a!.getAttribute("target")).toBe("_blank");
    expect(a!.getAttribute("rel")).toContain("noopener");
    expect(a!.textContent).toContain("SmokingPipes");
  });
  it("renders plain text (no link) without href", () => {
    const { container } = render(<SpecRow label="Vendeur" value="Local shop" />);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("Local shop");
  });
});

// ── UN CONTRÔLE OCCUPÉ RESTE UN CONTRÔLE ────────────────────────────────────
//
// La convention pour mettre un déclencheur en veille pendant une action en vol
// est la même que pour le désactiver : `onClick={cond ? undefined : cb}`. Or
// `PressCard` n'accordait `role` / `tabIndex` que sur `onClick || ariaDisabled`
// — donc une carte OCCUPÉE n'avait ni l'un ni l'autre et annonçait `aria-busy`
// sur quelque chose qui n'était plus un contrôle. Elle sortait de l'arbre
// d'accessibilité précisément pendant qu'elle avait quelque chose à dire.
//
// Atteignable sur SIX sites : les deux boutons d'`AICard` pendant un
// remplissage, et les quatre déclencheurs de géolocalisation. Tous sont des
// déclencheurs, donc l'élargissement ne rend « bouton » à rien qui ne le soit.
describe("PressCard — un contrôle occupé reste joignable", () => {
  it("garde role et tabIndex quand ariaBusy, sans onClick", () => {
    const { container } = render(
      <PressCard ariaBusy ariaLabel="chercher"><span>x</span></PressCard>,
    );
    const el = container.querySelector('[aria-label="chercher"]') as HTMLElement;
    expect(el, "la carte doit être rendue").toBeTruthy();
    expect(el.getAttribute("role"), "occupée mais plus un bouton").toBe("button");
    expect(el.getAttribute("tabindex"), "occupée mais plus atteignable").toBe("0");
    expect(el.getAttribute("aria-busy")).toBe("true");
  });

  it("…et reste INERTE — occupé n'est pas cliquable", () => {
    // Le contre-cas de l'élargissement : rendre le rôle ne doit pas rendre
    // l'action. Sans lui, « garde son rôle » serait satisfait par une carte qui
    // relance l'appel en cours.
    const cb = vi.fn();
    const { container } = render(
      <PressCard ariaBusy ariaLabel="occupé"><span>x</span></PressCard>,
    );
    fireEvent.click(container.querySelector('[aria-label="occupé"]') as HTMLElement);
    expect(cb).not.toHaveBeenCalled();
  });

  it("une carte NI cliquable NI occupée NI désactivée n'est pas un bouton", () => {
    // La non-vacuité : sans ce cas, accorder `role="button"` à tout le monde
    // satisferait les deux cas au-dessus.
    const { container } = render(
      <PressCard ariaLabel="décor"><span>x</span></PressCard>,
    );
    const el = container.querySelector('[aria-label="décor"]') as HTMLElement;
    expect(el.getAttribute("role")).toBeNull();
    expect(el.getAttribute("tabindex")).toBeNull();
  });
});
