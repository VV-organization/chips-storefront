import { describe, expect, it } from "vitest";

import { createScmmSnapshot, parseScmmPage } from "./scmm.contract";

const door = {
  appId: 252490,
  id: 3537763518,
  nameHash: "Military Bunker Door",
  name: "Military Bunker Door",
  workshopFileId: 1871289078,
  itemShortName: "wall.frame.garagedoor",
  itemType: "Garage Door",
  description: "A skin for the Garage Door.",
  tags: [{ category: "steamcat", value: "Misc" }],
  iconUrl: "https://cdn.example/3518.png",
};

function snapshot(rows: (typeof door)[]) {
  const pages = rows.map((row, index) => parseScmmPage(
    { page: index + 1, pageSize: 1, total: rows.length, items: [row] },
    { requestedStart: index, pageSize: 1 },
  ));
  return createScmmSnapshot(pages, new Set([door.nameHash, "Sinotype Charcoal"]), new Date(0));
}

describe("SCMM metadata contract", () => {
  it("collapses equivalent Steam classes across pages and accounts separately for filtered rows", () => {
    const rows = [
      { ...door, id: 3537763524, iconUrl: "https://cdn.example/3524.png" },
      { ...door, id: 0 },
      { ...door, id: 123, nameHash: "Unrequested" },
      door,
    ];
    const result = snapshot(rows);
    expect(result).toMatchObject({
      sourceItemCount: 4,
      collapsedDuplicateCount: 1,
      filteredOutCount: 2,
      items: [{ marketHashName: door.nameHash, providerItemId: String(door.id), imageUrl: door.iconUrl, raw: door }],
    });
    expect(snapshot(rows.reverse())).toEqual(result);
  });

  it.each([
    { workshopFileId: 234 },
    { itemShortName: "different.base" },
  ])("fingerprints changes to shared class identity (%j) independently of page order", (change) => {
    const original = [door, { ...door, id: 3537763524 }];
    const changed = original.map(row => ({ ...row, ...change }));
    const hash = snapshot(changed).sourceHash;
    expect(hash).not.toBe(snapshot(original).sourceHash);
    expect(snapshot(changed.reverse()).sourceHash).toBe(hash);
  });

  it.each([
    { workshopFileId: 0 },
    { workshopFileId: 234 },
    { description: "Different description" },
    { itemShortName: "different.base" },
  ])("rejects conflicting classes for the same market hash (%j)", (change) => {
    expect(() => snapshot([door, { ...door, id: 3537763524, ...change }]))
      .toThrow("CATALOG_METADATA_SCMM_AMBIGUOUS_MARKET_HASH");
  });

  it("rejects overlapping pages even if row counts match the advertised total", () => {
    expect(() => snapshot([door, door])).toThrow("CATALOG_METADATA_SCMM_PAGINATION_INVALID");
  });

  it("maps Rust metadata into publishable catalog metadata", () => {
    const page = parseScmmPage({
      page: 1,
      pageSize: 1,
      total: "1",
      items: [{
        appId: "252490",
        id: "123",
        nameHash: "Metal Facemask",
        name: "Metal Facemask",
        itemType: "Mask",
        iconUrl: "https://cdn.example/rust/metal-facemask.png",
        description: "Protects the face.",
        tags: [{ category: "scmmcat", value: "Armor" }],
        itemShortName: "metal.facemask",
        workshopFileId: "0",
      }],
    }, { pageSize: 1, requestedStart: 0 });

    const snapshot = createScmmSnapshot([page], new Set(["Metal Facemask"]), new Date("2026-07-31T10:00:00.000Z"));

    expect(snapshot).toMatchObject({
      provider: "scmm",
      game: "rust",
      locale: "en",
      sourceUrl: "https://api.scmm.app/api/item",
      sourceItemCount: 1,
      filteredOutCount: 0,
    });
    expect(snapshot.items).toEqual([
      expect.objectContaining({
        provider: "scmm",
        game: "rust",
        locale: "en",
        marketHashName: "Metal Facemask",
        title: "Metal Facemask",
        description: "Protects the face.",
        categoryName: "Armor",
        productType: "Mask",
        imageUrl: "https://cdn.example/rust/metal-facemask.png",
        tags: ["Armor", "Mask"],
      }),
    ]);
  });
});
