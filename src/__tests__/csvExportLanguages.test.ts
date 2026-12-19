// The app writes its CSV in the active language — and the round-trip is the
// contract that puts at stake, so it is exercised DIRECTLY rather than promised.
//
// These cases drive the REAL `buildCsvLines` (through the real hook) into the
// REAL `parseTobaccoCsv`, for every language in the registry. They rewrite no
// table: they DERIVE the expected headers and values from `CSV_COLUMNS` /
// `CSV_VALUES`, otherwise they would be a second copy of them — precisely the
// failure that gave birth to `CSV_DELIM`.
//
// THE ORDER OF THE TWO HALVES IS THE GUARANTEE, and it is worth saying: the
// reader learned the six languages BEFORE the writer emitted any of them. That
// is what makes the switch safe, and it is also what these cases measure —
// every emitted cell must fold back onto the field that carries it.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useExportImport } from "../hooks/useExportImport";
import {
  parseTobaccoCsv,
  csvHeader,
  csvValue,
  csvLang,
  _CSV_COLUMNS_FOR_TESTS as CSV_COLUMNS,
  _CSV_VALUES_FOR_TESTS as CSV_VALUES,
} from "../utils/csvImport";
import { LANGUAGES } from "../i18n/languages";
import {
  CATS_EN, CUTS_EN, SHAPES_EN, BENDS_EN, FILTERS_EN, BOWL_MATS_EN,
  STEM_MATS_EN, FINISHES_EN, ACC_TYPES_EN, LIGHTER_FUELS_EN, xlValue,
} from "../constants";
import { INIT } from "../constants";

beforeEach(() => { vi.clearAllMocks(); });

/** A cellar with one blend carrying ALL THREE statuses, so that every closed
 *  value is actually emitted at least once. One lot per status: without that,
 *  « Aufgeraucht » would be written by nobody and the case would be hollow. */
function makeCellar() {
  const lot = (id: number, status: string, extra: Record<string, any>) => ({
    id, status, weightG: "50", weightInitial: "50",
    originalStatus: status === "finished" ? "cellar" : status,
    datePurchased: "2024-03-15", dateProduction: "2022",
    boxNumber: String(id), storageLocation: "Armoire A", price: "14.90",
    seller: "smokingpipes.com", sellerUrl: "", disposed: false, ...extra,
  });
  return {
    ...INIT,
    tobaccos: [{
      id: 1, brand: "Brackwater", name: "Duskfall",
      category: "Anglais", cut: "Ribbon", blend: "Virginia, Latakia",
      force: "4", roomNote: "3", taste: "3", rating: "4", rebuy: true,
      tastingNotes: "", description: "", agingMax: "12", imageUrl: "",
      lots: [
        lot(100, "cellar", {}),
        lot(101, "jar", { dateOpened: "2025-06-01" }),
        lot(102, "finished", { dateOpened: "2025-01-02", dateFinished: "2025-06-30", disposed: true }),
      ],
    }],
    nxT: 2, nxP: 1, nxJ: 1, nxW: 1, nxA: 1,
  };
}

function exportCsv(data: any, lang: string): string {
  const { result } = renderHook(() =>
    useExportImport({
      data, save: vi.fn(),
      withPhotos: vi.fn().mockImplementation((d: any) => Promise.resolve(d)),
      nav: vi.fn(), t: (k: string) => k, excludeApiKey: false, apiKey: "",
      weightUnit: "g", lengthUnit: "mm", currencySymbol: "€", dateFormat: "fr",
      ageLabel: () => "", stageImport: vi.fn(), lang,
    } as any),
  );
  return result.current.buildCsvLines().join("\r\n");
}

describe("an export re-imports in every language", () => {
  for (const { code } of LANGUAGES) {
    it(`${code}: the round trip returns the same data`, () => {
      const csv = exportCsv(makeCellar(), code);
      const r = parseTobaccoCsv(csv);

      // The half that matters: every emitted cell was UNDERSTOOD. If a header
      // did not fold back, the column would be mute and the field empty.
      expect(r.tobaccos.length, `${code}: the blend must come back`).toBe(1);
      const tb = r.tobaccos[0]!;
      expect(tb.brand).toBe("Brackwater");
      expect(tb.name).toBe("Duskfall");
      expect(tb.category).toBe("Anglais");
      expect(tb.cut).toBe("Ribbon");
      expect(tb.blend).toBe("Virginia, Latakia");
      expect(String(tb.force)).toBe("4");
      expect(String(tb.roomNote), `${code}: Room Note is a data column`).toBe("3");
      expect(String(tb.taste)).toBe("3");
      expect(String(tb.rating)).toBe("4");
      expect(tb.rebuy, `${code}: this language's « oui » word`).toBe(true);
      expect(tb.agingMax).toBe("12");

      // The three statuses, in the order they were written. That is the silent
      // defect that motivated all of this: an unplaced word falls back to cellar.
      expect(tb.lots.map((l: any) => l.status)).toEqual(["cellar", "jar", "finished"]);
      expect(tb.lots[2]!.disposed, `${code}: « éliminé » must survive`).toBe(true);
      expect(tb.lots.map((l: any) => l.weightG)).toEqual(["50", "50", "50"]);
      // The price is compared as a NUMBER: the reader normalises « 14.90 » to
      // « 14.9 », which it has always done and which is correct — the cell
      // carries a number, not a string. Pinning the string would measure the
      // formatting, not the round-trip.
      expect(tb.lots.map((l: any) => parseFloat(l.price))).toEqual([14.9, 14.9, 14.9]);
      expect(tb.lots.map((l: any) => l.boxNumber)).toEqual(["100", "101", "102"]);
      expect(tb.lots[0]!.storageLocation).toBe("Armoire A");
      expect(tb.lots[1]!.dateOpened).toBe("2025-06-01");
      expect(tb.lots[2]!.dateFinished).toBe("2025-06-30");

      // …and NOTHING was flagged: a misunderstood header would also show here,
      // otherwise the case above could pass by accident.
      expect(r.skipped, `${code}: no row lost`).toBe(0);
      expect(r.badStatus, `${code}: no unreadable status`).toBe(0);
      expect(r.badCategory + r.badCut, `${code}: the taxonomy stays readable`).toBe(0);
    });

    it(`${code}: the CATEGORY goes out translated and comes back canonical`, () => {
      // The round-trip of the re-read pair. `Anglais` is written « Inglés » /
      // « Englisch » and must come back as `Anglais` — otherwise it would fall
      // back to « Autre » SILENTLY, the defect this work spent three builds closing.
      const csv = exportCsv(makeCellar(), code);
      const cells = csv.split(/\r?\n/)[1]!.split(";").map((c) => c.replace(/^"|"$/g, ""));
      expect(cells, `${code} must write the translated category`)
        .toContain(xlValue("Anglais", CATS_EN, code));
      const r = parseTobaccoCsv(csv);
      expect(r.tobaccos[0]!.category, `${code}: and it must come back canonical`).toBe("Anglais");
      expect(r.badCategory, `${code}: a word of the app's own is not flagged`).toBe(0);
    });

    it(`${code}: the header is really written in that language`, () => {
      // The counter-case. Without it, a `csvHeader` that always returned
      // French would pass the round-trip above perfectly — the reader
      // understands French — and the whole feature would be green without
      // existing.
      const head = exportCsv(makeCellar(), code).split(/\r?\n/)[0]!;
      expect(head, `${code}: the brand column`).toContain(csvHeader("brand", code));
      expect(head, `${code}: the name column`).toContain(csvHeader("name", code));
      expect(head, `${code}: the status column`).toContain(csvHeader("status", code));
      if (code !== "fr") {
        expect(head, `${code} must not render the French header`)
          .not.toContain(CSV_COLUMNS["brand"]!["fr"]!);
      }
    });

    it(`${code}: the VALUES are written in that language too`, () => {
      // THIS CASE EXISTS BECAUSE A PROBE STAYED GREEN. Hard-coding the French
      // statuses back into the export reddened NOTHING: the reader understands
      // French in every language, so the round-trip passed, and the
      // counter-case above only looks at the HEADERS.
      // The absorbing layer was the reader itself.
      // `csvEsc` quotes EVERY cell, so the quotes are stripped before
      // comparing — otherwise the case would fail even in French and would
      // blame the code instead of its own splitting.
      const rows = exportCsv(makeCellar(), code).split(/\r?\n/).slice(1);
      const cells = rows.join(";").split(";").map((c) => c.replace(/^"|"$/g, ""));
      for (const st of ["cellar", "jar", "finished"] as const) {
        expect(cells, `${code}: « ${csvValue(st, code)} » must be written`)
          .toContain(csvValue(st, code));
      }
      if (code !== "fr") {
        for (const st of ["cellar", "jar", "finished"] as const) {
          const fr = CSV_VALUES[st]!["fr"]!;
          if (fr === csvValue(st, code)) continue; // a word both share
          expect(cells, `${code} must not write the French word « ${fr} »`).not.toContain(fr);
        }
      }
    });
  }
});

describe("both tables cover the registry, with no gap", () => {
  it("every field carries all six languages", () => {
    const codes = LANGUAGES.map((l) => l.code).sort();
    for (const [field, row] of Object.entries(CSV_COLUMNS)) {
      expect(Object.keys(row).sort(), `field ${field}`).toEqual(codes);
      for (const c of codes) {
        expect(String(row[c] || "").trim(), `${field}.${c} must not be empty`).not.toBe("");
      }
    }
    expect(Object.keys(CSV_COLUMNS).length, "the table must not be empty").toBeGreaterThan(20);
  });

  it("every closed value carries all six languages", () => {
    const codes = LANGUAGES.map((l) => l.code).sort();
    for (const [key, row] of Object.entries(CSV_VALUES)) {
      expect(Object.keys(row).sort(), `value ${key}`).toEqual(codes);
    }
  });

  // The TOBACCOS block is the only one the reader parses: `parseTobaccoCsv`
  // stops at the first `=== SECTION ===` marker. The columns of the other four
  // blocks are therefore display-only and carry NO folding constraint —
  // listing them here would demand a guarantee from them that makes no sense,
  // i.e. the over-strict guard that gets correct code rewritten.
  const DISPLAY_ONLY = new Set([
    "age", "pipeModel", "shape", "bend", "length", "filterType", "chamberDiameter",
    "chamberDepth", "bowlMaterial", "stemMaterial", "finish", "notes", "priority",
    "accType", "fuel", "sessDate", "sessTime", "sessTobacco", "sessPipe",
    "duration", "smoked", "aromas", "place", "city", "country", "lat", "lng",
  ]);

  it("every header of the TOBACCOS block folds onto ITS field", () => {
    // The guarantee, derived rather than rewritten: the writer cannot emit a
    // column that the reader would attribute to another field — that would be
    // worse than a mute column, the data would land elsewhere.
    let checked = 0;
    for (const { code } of LANGUAGES) {
      for (const field of Object.keys(CSV_COLUMNS)) {
        if (DISPLAY_ONLY.has(field)) continue;
        checked++;
        const header = csvHeader(field, code);
        const r = parseTobaccoCsv(
          `${csvHeader("brand", code)};${csvHeader("name", code)};${header}\nBrackwater;Duskfall;x\n`,
        );
        expect(r.headers, `${code}/${field}: « ${header} » must be recognised`).toContain(field);
      }
    }
    // Non-vacuity: widening `DISPLAY_ONLY` by mistake would empty the loop
    // without reddening anything — a check that has stopped checking.
    expect(checked, "the loop must have examined the tobaccos block").toBeGreaterThan(100);
  });

  it("and the display-only columns carry all six languages too", () => {
    // They escape folding, not translation: that is what avoids the MIXED
    // file (tobaccos block translated, the other four in French).
    const codes = LANGUAGES.map((l) => l.code).sort();
    let seen = 0;
    for (const field of DISPLAY_ONLY) {
      const row = CSV_COLUMNS[field];
      expect(row, `${field} must exist in the table`).toBeTruthy();
      expect(Object.keys(row!).sort(), `field ${field}`).toEqual(codes);
      seen++;
    }
    expect(seen).toBe(DISPLAY_ONLY.size);
  });

  it("every closed value is a word the reader places", () => {
    const head = "Marque;Nom;Poids (g);Statut;A reprendre";
    for (const { code } of LANGUAGES) {
      for (const st of ["cellar", "jar", "finished"] as const) {
        const r = parseTobaccoCsv(`${head}\nBrackwater;Duskfall;50;${csvValue(st, code)};\n`);
        expect(r.tobaccos[0]!.lots[0]!.status, `${code} : « ${csvValue(st, code)} »`).toBe(st);
      }
      const yes = parseTobaccoCsv(`${head}\nBrackwater;Duskfall;50;;${csvValue("yes", code)}\n`);
      expect(yes.tobaccos[0]!.rebuy, `${code}: yes`).toBe(true);
      const no = parseTobaccoCsv(`${head}\nBrackwater;Duskfall;50;;${csvValue("no", code)}\n`);
      expect(no.tobaccos[0]!.rebuy, `${code}: no`).toBe(false);
    }
  });
});

describe("the FRENCH header row is the historical contract", () => {
  // THIS CASE EXISTS BECAUSE I BROKE IT WITHOUT ANYTHING TURNING RED.
  //
  // While moving the headers out of a literal array into `CSV_COLUMNS`, I
  // stripped the accent from « Éliminé » and lost the « (ans) » of « Age max
  // cave » — two regressions in the FRENCH column, i.e. in the form the app
  // has always emitted and that the files already in users' hands carry. The
  // 51 cases in this file stayed green: they checked that each language writes
  // ITS form and that everything reads back, never WHICH form French writes.
  // Found by RENDERING an export and reading it.
  //
  // The list is frozen, like `catalogue-excerpt`: it is not derived from the
  // code it guards, otherwise it would guard nothing. Changing it is a
  // DECISION — the reader folds accents and units, so nothing breaks
  // functionally, and that is precisely why the drift is silent and deserves
  // a gate.
  //
  // DECISION, BUILD 64: « Plus disponible » goes in after « A reprendre ». A
  // column ADDED, not renamed — an older file does not have it and reads back
  // identically (the key stays absent), and an older build reading a recent
  // file files it among the ignored columns.
  const FR_TOBACCO = [
    "Marque", "Nom", "Categorie", "Composition", "Coupe", "Force", "Room Note",
    "Gout", "Description", "Note", "A reprendre", "Plus disponible", "Notes degustation",
    "Age max cave (ans)", "Statut", "Éliminé", "Poids (g)", "Poids initial (g)",
    "Statut origine", "Date achat", "Date production", "Date mise en pot",
    "Date fin", "No boite", "Lieu de stockage", "Prix (€)", "Vendeur",
    "Site vendeur", "Age", "Image URL",
  ];

  it("the tobaccos block comes out exactly as it always has", () => {
    const head = exportCsv(makeCellar(), "fr").split(/\r?\n/)[0]!
      .split(";").map((c) => c.replace(/^"|"$/g, ""));
    expect(head).toEqual(FR_TOBACCO);
  });

  it("and the accented columns of the other blocks stay accented", () => {
    // The other three I had stripped of their accents, in the sessions block.
    const csv = exportCsv(makeCellar(), "fr");
    for (const h of ["Durée (min)", "Quantité fumée (g)", "Arômes"]) {
      expect(csv, `« ${h} » was accented before and must stay so`).toContain(h);
    }
  });
});

describe("the enums of the FOUR OTHER BLOCKS are translated too", () => {
  // THIS BLOCK EXISTS BECAUSE A PROBE STAYED GREEN — the third time, and for
  // a reason different from the previous two: the test cellar contained no
  // pipe, no accessory and no wish, so ten enumeration columns were asserted
  // by nobody. The absorbing layer was no longer the reader but the FIXTURE.
  //
  // These columns are display-only (the reader stops at the first marker), so
  // nothing brings them back: only their WRITING can be measured.
  function fullCellar() {
    return {
      ...INIT,
      pipes: [{
        id: 1, brand: "Halvorsen", name: "Foxtrot", shape: "Tulipe",
        courbure: "Droite", length: "140", weight: "45", filterType: "Métal",
        chamberDiameter: "19", chamberDepth: "40", bowlMaterial: "Argile",
        stemMaterial: "Acrylique", finish: "Lisse", datePurchased: "2023",
        dateProduction: "2022", price: "120", seller: "x", rating: "5",
        status: "active", description: "", notes: "", imageUrl: "", maintenance: [],
      }],
      accessories: [{
        id: 1, brand: "Vondel", name: "Aria", type: "Briquet", fuel: "Essence",
        status: "active", datePurchased: "2024", price: "30", seller: "y",
        rating: "4", notes: "", imageUrl: "",
      }],
      wishlist: [{
        id: 1, brand: "Vondel", name: "Nº 7", category: "Anglais", blend: "",
        cut: "Autre", force: "3", roomNote: "2", taste: "3", description: "",
        agingMax: "10", tastingNotes: "", notes: "", priority: "high", imageUrl: "",
      }],
      nxT: 1, nxP: 2, nxJ: 1, nxW: 2, nxA: 2,
    };
  }

  // EVERY chosen value MUST differ in the five non-French languages, and it is
  // the next case that enforces it rather than a comment. The `_XX` maps are
  // SPARSE: jargon (« Billiard », « Flake ») is not in them, so its translated
  // label EQUALS the canonical value — and an assertion written on it passes
  // whether `xlValue` is called or not. That is exactly what happened: the
  // first version of this block used « Billiard » and a probe that removed the
  // shape translation stayed GREEN.
  const CASES: Array<[string, string, any]> = [
    ["pipe shape", "Tulipe", SHAPES_EN],
    ["bend", "Droite", BENDS_EN],
    ["filter", "Métal", FILTERS_EN],
    ["bowl material", "Argile", BOWL_MATS_EN],
    ["stem material", "Acrylique", STEM_MATS_EN],
    ["finish", "Lisse", FINISHES_EN],
    ["accessory type", "Briquet", ACC_TYPES_EN],
    ["fuel", "Essence", LIGHTER_FUELS_EN],
    ["wish category", "Anglais", CATS_EN],
    ["wish cut", "Autre", CUTS_EN],
  ];

  it("the test values are DISCRIMINATING — otherwise the block would be hollow", () => {
    // The non-vacuity guard, and it is load-bearing: if a map ever lost its
    // translation for one of these values, the cases below would pass without
    // measuring anything. Here, they say so.
    for (const [what, canon, map] of CASES) {
      for (const { code } of LANGUAGES) {
        if (code === "fr") continue;
        expect(xlValue(canon, map, code), `${what}: « ${canon} » must differ in ${code}`)
          .not.toBe(canon);
      }
    }
  });

  for (const { code } of LANGUAGES) {
    it(`${code}: the ten enumeration columns carry the language's word`, () => {
      const cells = exportCsv(fullCellar(), code)
        .split(/\r?\n/).join(";").split(";").map((c) => c.replace(/^"|"$/g, ""));
      for (const [what, canon, map] of CASES) {
        const want = xlValue(canon, map, code);
        expect(cells, `${code}: ${what} must be written « ${want} »`).toContain(want);
      }
    });

    it(`${code}: a wish's priority is no longer an internal token`, () => {
      // « high » was written as is, in every language — a token the user sees
      // nowhere else in the app.
      const cells = exportCsv(fullCellar(), code)
        .split(/\r?\n/).join(";").split(";").map((c) => c.replace(/^"|"$/g, ""));
      expect(cells, `${code}: the raw token must no longer come out`).not.toContain("high");
      expect(cells.some((c) => c && c !== "high"), "non-vacuity").toBe(true);
    });
  }
});

describe("the TEMPLATE fills in and re-imports in every language", () => {
  // The real journey of the non-French-speaking user, and the reason all of
  // this exists: you download the template BECAUSE YOU DO NOT KNOW which
  // columns to write. Checking it on the export alone would leave the front
  // door — the only one nobody re-reads before using it — covered by
  // nothing.
  function templateCsv(lang: string): string {
    let text = "";
    const RealBlob = (globalThis as any).Blob;
    (globalThis as any).Blob = class extends RealBlob {
      constructor(parts: any[], o: any) { super(parts, o); text = String(parts[0]); }
    };
    (globalThis as any).URL.createObjectURL = vi.fn().mockReturnValue("blob:fake");
    const { result } = renderHook(() =>
      useExportImport({
        data: { ...INIT }, save: vi.fn(),
        withPhotos: vi.fn().mockImplementation((d: any) => Promise.resolve(d)),
        nav: vi.fn(), t: (k: string) => k, excludeApiKey: false, apiKey: "",
        weightUnit: "g", lengthUnit: "mm", currencySymbol: "€", dateFormat: "fr",
        ageLabel: () => "", stageImport: vi.fn(), lang,
      } as any),
    );
    result.current.doDownloadCsvTemplate();
    (globalThis as any).Blob = RealBlob;
    return text;
  }

  for (const { code } of LANGUAGES) {
    it(`${code}: the downloaded template imports as is`, () => {
      const r = parseTobaccoCsv(templateCsv(code));
      // Two sample rows for ONE blend, hence two lots.
      expect(r.tobaccos.length, `${code}: the template must produce a blend`).toBe(1);
      expect(r.tobaccos[0]!.lots.length, `${code}: its two sample lots`).toBe(2);
      // The two sample statuses, in order — that is what the template
      // DEMONSTRATES to the reader: the word the app expects in their language.
      expect(r.tobaccos[0]!.lots.map((l: any) => l.status)).toEqual(["jar", "cellar"]);
      expect(r.tobaccos[0]!.rebuy, `${code}: the sample « oui »`).toBe(true);
      expect(r.badStatus, `${code}: nothing to flag on our own template`).toBe(0);
      expect(r.skipped, `${code}: no row lost`).toBe(0);
    });
  }

  it("and its header is that of the requested language", () => {
    // Counter-case: without it, a template left in French would pass the six
    // cases above without failing, since the reader understands French.
    for (const { code } of LANGUAGES) {
      const head = templateCsv(code).split(/\r?\n/)[0]!;
      expect(head, `${code}: the brand column`).toContain(csvHeader("brand", code));
      if (code !== "fr") {
        expect(head, `${code} must not render the French header`)
          .not.toContain(CSV_COLUMNS["brand"]!["fr"]!);
      }
    }
  });

  it("and its sample VALUES too — that is what the template demonstrates", () => {
    // SECOND time the same probe stays green for the same reason: hard-coding
    // « Pot » and « Oui » back into the sample rows reddened nothing, since the
    // reader understands French. Yet the template exists to SHOW a reader the
    // word the app expects in THEIR language — a template that shows the
    // French word does not do its job even if the file imports. The absorbing
    // layer is, again, the reader.
    for (const { code } of LANGUAGES) {
      const rows = templateCsv(code).split(/\r?\n/).slice(1);
      const cells = rows.join(";").split(";").map((c) => c.replace(/^"|"$/g, ""));
      for (const key of ["jar", "cellar", "yes"] as const) {
        expect(cells, `${code}: the template must show « ${csvValue(key, code)} »`)
          .toContain(csvValue(key, code));
        if (code === "fr") continue;
        const fr = CSV_VALUES[key]!["fr"]!;
        if (fr === csvValue(key, code)) continue;
        expect(cells, `${code} must not show the French word « ${fr} »`).not.toContain(fr);
      }
    }
  });
});

describe("an unknown code falls back to the CANONICAL form", () => {
  it("csvLang returns « fr », not « en », for a language the app does not write", () => {
    // The fallback is FRENCH here, the opposite of the rest of the app. This
    // module produces the form every build has always been able to read: an
    // unknown code must give the most re-importable file, not the most readable.
    expect(csvLang("zz")).toBe("fr");
    expect(csvLang("")).toBe("fr");
    expect(csvLang(undefined)).toBe("fr");
    expect(csvLang("__proto__"), "a forged key must not get through").toBe("fr");
    expect(csvLang("de")).toBe("de");
  });

  it("and an export in an unknown language still re-imports", () => {
    const r = parseTobaccoCsv(exportCsv(makeCellar(), "zz"));
    expect(r.tobaccos.length).toBe(1);
    expect(r.tobaccos[0]!.lots.map((l: any) => l.status)).toEqual(["cellar", "jar", "finished"]);
  });
});

// « Plus disponible » across the CSV, in every language the writer speaks:
// the flag goes out as that language's YES and comes back as `true`; an
// undecided tabac goes out BLANK and comes back with no key at all — not a
// `false` the file never said.
describe("the « Plus disponible » column round-trips", () => {
  it("in all six languages", () => {
    for (const { code } of LANGUAGES) {
      const on = makeCellar();
      (on.tobaccos[0] as any).discontinued = true;
      const back = parseTobaccoCsv(exportCsv(on, code));
      expect(back.tobaccos[0]!.discontinued, `${code}: flagged`).toBe(true);
      const off = parseTobaccoCsv(exportCsv(makeCellar(), code));
      expect("discontinued" in off.tobaccos[0]!, `${code}: not flagged`).toBe(false);
    }
  });
  it("« Non » sets nothing — only a yes flags the tobacco", () => {
    const r = parseTobaccoCsv(`Marque;Nom;Plus disponible\nBrackwater;Duskfall;${csvValue("no", "fr")}\n`);
    expect("discontinued" in r.tobaccos[0]!).toBe(false);
  });
});
