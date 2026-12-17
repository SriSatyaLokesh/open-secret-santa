import { describe, expect, it } from "vitest";
import { openCardsNoticeKey } from "../web/lib/utils";

describe("openCardsNoticeKey", () => {
  it("returns null when cards were never opened and are not open", () => {
    expect(openCardsNoticeKey({ id: "g1", openCards: false, cardsOpenedAt: null })).toBeNull();
  });

  it("returns distinct stable keys for open vs closed state with the same cardsOpenedAt", () => {
    const openedAt = "2026-12-17T10:00:00.000Z";
    const openKey = openCardsNoticeKey({ id: "g1", openCards: true, cardsOpenedAt: openedAt });
    const closedKey = openCardsNoticeKey({ id: "g1", openCards: false, cardsOpenedAt: openedAt });

    expect(openKey).toBe("ss_dismiss_open_cards:g1:2026-12-17T10:00:00.000Z:open");
    expect(closedKey).toBe("ss_dismiss_open_cards:g1:2026-12-17T10:00:00.000Z:closed");
    expect(openKey).not.toBe(closedKey);
    expect(openCardsNoticeKey({ id: "g1", openCards: true, cardsOpenedAt: openedAt })).toBe(openKey);
  });

  it("returns a distinct key when cards are re-opened with a newer cardsOpenedAt", () => {
    const first = openCardsNoticeKey({ id: "g1", openCards: true, cardsOpenedAt: "2026-12-17T10:00:00.000Z" });
    const reopened = openCardsNoticeKey({ id: "g1", openCards: true, cardsOpenedAt: "2026-12-17T11:30:00.000Z" });

    expect(reopened).not.toBe(first);
  });

  it("returns distinct keys for different group ids", () => {
    const openedAt = "2026-12-17T10:00:00.000Z";
    expect(openCardsNoticeKey({ id: "g1", openCards: true, cardsOpenedAt: openedAt }))
      .not.toBe(openCardsNoticeKey({ id: "g2", openCards: true, cardsOpenedAt: openedAt }));
  });

  it("uses open fallback when openCards is true and cardsOpenedAt is null", () => {
    expect(openCardsNoticeKey({ id: "g1", openCards: true, cardsOpenedAt: null }))
      .toBe("ss_dismiss_open_cards:g1:open:open");
  });
});
