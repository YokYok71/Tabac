// The « Contacter le développeur » modal (ContactModal.tsx), driven for real with a
// fake fetch. What matters beyond "it sends": it reports a typed message as
// unsaved work (deferAutoUpdate) only while one exists, and stops on unmount.
import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { fireEvent, screen, waitFor, act } from "@testing-library/react";
import { renderWithCtx } from "./viewTestUtils.tsx";
import { CuratorContactModal } from "../views/curator/ContactModal.tsx";
import { CONTACT_EMAIL } from "../constants.ts";

function okFetch(body: unknown = { ok: true }, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;
}

function setup(fetchImpl: typeof fetch, open = true) {
  const setContactFormOpen = vi.fn();
  const onClose = vi.fn();
  const r = renderWithCtx(<CuratorContactModal open={open} onClose={onClose} fetchImpl={fetchImpl} />, { setContactFormOpen });
  return { ...r, setContactFormOpen, onClose };
}

const messageBox = () => screen.getByLabelText("contact_lbl_message");
const sendBtn = () => screen.getByRole("button", { name: "contact_btn_send" });

describe("CuratorContactModal", () => {
  it("keeps Send active on an empty draft, and explains instead of sending", async () => {
    // Greyed out, it read as broken (user report, 19 Dec 2026). It stays
    // tappable; the empty draft is refused locally, with no request.
    const f = okFetch();
    setup(f);
    expect(sendBtn()).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(sendBtn());
    await screen.findByText("contact_err_message_required");
    expect(f).not.toHaveBeenCalled();
    // Typing clears the hint.
    fireEvent.change(messageBox(), { target: { value: "B" } });
    expect(screen.queryByText("contact_err_message_required")).toBeNull();
  });

  it("sends, confirms, and clears the draft", async () => {
    const f = okFetch();
    setup(f);
    fireEvent.change(screen.getByLabelText("contact_lbl_name"), { target: { value: "Ann" } });
    fireEvent.change(messageBox(), { target: { value: "Bonjour" } });
    fireEvent.click(sendBtn());
    await screen.findByText("contact_sent");
    const body = JSON.parse((f as any).mock.calls[0][1].body);
    expect(body).toMatchObject({ name: "Ann", message: "Bonjour", lang: "fr" });
    expect(body.build).toMatch(/·/);
    // The form is gone; only the confirmation and its close button remain.
    expect(screen.queryByLabelText("contact_lbl_message")).toBeNull();
  });

  it("shows the Worker's refusal and keeps the draft", async () => {
    setup(okFetch({ ok: false, error: "rate_limited" }, 429));
    fireEvent.change(messageBox(), { target: { value: "Bonjour" } });
    fireEvent.click(sendBtn());
    await screen.findByText("contact_err_rate_limited");
    expect(messageBox()).toHaveValue("Bonjour");
  });

  it("fills the fallback address from .env (CONTACT_EMAIL), never shows the placeholder", async () => {
    const t = (k: string) => k === "contact_err_unavailable" ? "Write to {email}." : k;
    renderWithCtx(<CuratorContactModal open onClose={vi.fn()} fetchImpl={okFetch({ ok: false, error: "send_failed" }, 502)} />, { t, setContactFormOpen: vi.fn() });
    fireEvent.change(messageBox(), { target: { value: "Bonjour" } });
    fireEvent.click(sendBtn());
    await screen.findByText(`Write to ${CONTACT_EMAIL}.`);
    expect(CONTACT_EMAIL).toMatch(/^[^@\s]+@[^@\s]+\.[^@\s]+$/);
  });

  it("reports a typed message as unsaved work, and stops once sent", async () => {
    const { setContactFormOpen } = setup(okFetch());
    expect(setContactFormOpen).toHaveBeenLastCalledWith(false);
    fireEvent.change(messageBox(), { target: { value: "B" } });
    expect(setContactFormOpen).toHaveBeenLastCalledWith(true);
    fireEvent.click(sendBtn());
    await screen.findByText("contact_sent");
    await waitFor(() => expect(setContactFormOpen).toHaveBeenLastCalledWith(false));
  });

  it("does not report a draft while the modal is closed", () => {
    // Closed through its own state, INSIDE the provider. A bare `rerender`
    // drops the AppCtx wrapper, which swaps the ctx setter and fires the
    // cleanup — it passed even with the `open &&` guard deleted (probed).
    function Harness() {
      const [o, setO] = useState(true);
      return <>
        <button onClick={() => setO(false)}>close-harness</button>
        <CuratorContactModal open={o} onClose={() => setO(false)} fetchImpl={okFetch()} />
      </>;
    }
    const setContactFormOpen = vi.fn();
    renderWithCtx(<Harness />, { setContactFormOpen });
    fireEvent.change(messageBox(), { target: { value: "B" } });
    expect(setContactFormOpen).toHaveBeenLastCalledWith(true);
    const calls = setContactFormOpen.mock.calls.length;
    fireEvent.click(screen.getByText("close-harness"));
    expect(setContactFormOpen.mock.calls.length).toBeGreaterThan(calls);
    expect(setContactFormOpen).toHaveBeenLastCalledWith(false);
  });

  it("clears the report on unmount, so a closed Settings never blocks an update", () => {
    const { setContactFormOpen, unmount } = setup(okFetch());
    fireEvent.change(messageBox(), { target: { value: "B" } });
    expect(setContactFormOpen).toHaveBeenLastCalledWith(true);
    act(() => unmount());
    expect(setContactFormOpen).toHaveBeenLastCalledWith(false);
  });
});
