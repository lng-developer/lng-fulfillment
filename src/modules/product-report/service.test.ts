import assert from "node:assert/strict";
import test from "node:test";
import { aggregateShippedItems, resolveMonthRange } from "./service";

test("month range uses Vietnam time boundaries", () => {
  const { from, to } = resolveMonthRange("2026-12");
  assert.equal(from.toISOString(), "2026-11-30T17:00:00.000Z");
  assert.equal(to.toISOString(), "2026-12-31T17:00:00.000Z");
});

test("defaults to the current Vietnam month", () => {
  // 2026-12-31 18:00 UTC is already 2027-01-01 in Vietnam.
  assert.equal(resolveMonthRange(null, new Date("2026-12-31T18:00:00Z")).month, "2027-01");
});

test("rejects malformed month", () => {
  assert.throws(() => resolveMonthRange("2026-13"));
  assert.throws(() => resolveMonthRange("12-2026"));
});

test("groups by sku/style/size/color, deduplicates orderNumbers, filters, and keeps full facets", () => {
  const items = [
    { orderNumber: "ORD-1", sku: "TEE", name: "Tee", quantity: 2, style: "Cotton", size: "M", color: "Black" },
    { orderNumber: "ORD-2", sku: "TEE", name: "Tee", quantity: 3, style: "Cotton", size: "M", color: "Black" },
    { orderNumber: "ORD-2", sku: "TEE", name: "Tee", quantity: 1, style: "Canvas", size: "L", color: "White" },
    { orderNumber: "ORD-3", sku: "CAP", name: "Cap", quantity: 4, style: null, size: null, color: "Black" },
  ];

  const all = aggregateShippedItems(items, {});
  assert.equal(all.totalQuantity, 10);
  assert.deepEqual(all.rows.map((r) => [r.sku, r.style, r.size, r.color, r.quantity, r.orderNumbers]), [
    ["TEE", "Cotton", "M", "Black", 5, ["ORD-1", "ORD-2"]],
    ["CAP", null, null, "Black", 4, ["ORD-3"]],
    ["TEE", "Canvas", "L", "White", 1, ["ORD-2"]],
  ]);
  assert.deepEqual(all.styles, ["Canvas", "Cotton"]);
  assert.deepEqual(all.sizes, ["L", "M"]);
  assert.deepEqual(all.colors, ["Black", "White"]);

  const cotton = aggregateShippedItems(items, { style: "Cotton" });
  assert.equal(cotton.totalQuantity, 5);
  assert.deepEqual(cotton.styles, ["Canvas", "Cotton"]);

  const black = aggregateShippedItems(items, { color: "Black" });
  assert.equal(black.totalQuantity, 9);
  assert.deepEqual(black.colors, ["Black", "White"]);

  assert.equal(aggregateShippedItems(items, { size: "M", color: "White" }).totalQuantity, 0);
});

test("style, size, and color fall back to vendor customization options", async () => {
  const { resolveProductAttributes } = await import("./attributes");
  const options = [
    { label: "Personalization", value: "Anna" },
    { label: "Material / Style", value: " Heavy Cotton " },
    { label: "Shirt Size", value: " XL " },
    { label: "Colour", value: "Navy" },
  ];

  assert.deepEqual(resolveProductAttributes(null, options), {
    style: "Heavy Cotton",
    size: "XL",
    color: "Navy",
  });
  assert.deepEqual(
    resolveProductAttributes({ sizeValue: "M", colorValue: null }, options),
    { style: "Heavy Cotton", size: "M", color: "Navy" },
  );
  assert.deepEqual(resolveProductAttributes(null, []), {
    style: null,
    size: null,
    color: null,
  });
});

test("ignores font/text/border customization options when resolving style, size, and color", async () => {
  const { resolveProductAttributes } = await import("./attributes");
  const options = [
    { label: "Font Style", value: "Script" },
    { label: "Font Size", value: "24pt" },
    { label: "Text Color", value: "Gold" },
    { label: "Style", value: "Hoodie" },
    { label: "Size", value: "L" },
    { label: "Color", value: "Black" },
  ];

  assert.deepEqual(resolveProductAttributes(null, options), {
    style: "Hoodie",
    size: "L",
    color: "Black",
  });

  assert.deepEqual(
    resolveProductAttributes(null, [
      { label: "Font Style", value: "Bold" },
      { label: "Border Color", value: "Red" },
    ]),
    { style: null, size: null, color: null },
  );
});

test("treats 'Choose Color Style' as color, not style, and prefers exact 'Material'", async () => {
  const { resolveProductAttributes } = await import("./attributes");
  assert.deepEqual(
    resolveProductAttributes(null, [
      { label: "Custom Name", value: "Boot Boogie Babes" },
      { label: "Choose Color Style", value: "Pink" },
      { label: "Material", value: "Car Ornament" },
      { label: "Print Side", value: "Print One Side" },
      { label: "Choose Pack", value: "Pack 1" },
    ]),
    { style: "Car Ornament", size: null, color: "Pink" },
  );

  assert.deepEqual(
    resolveProductAttributes(null, [{ label: "Choose Color Style", value: "Pink" }]),
    { style: null, size: null, color: "Pink" },
  );
});

test("resolveReportRange supports Vietnam-time from/to date filters", async () => {
  const { resolveReportRange } = await import("./service");

  const singleDay = resolveReportRange({ month: "2026-12", from: "2026-12-09", to: "2026-12-09" });
  assert.equal(singleDay.from.toISOString(), "2026-12-08T17:00:00.000Z");
  assert.equal(singleDay.to.toISOString(), "2026-12-09T17:00:00.000Z");

  assert.throws(() => resolveReportRange({ month: "2026-12", from: "2026-12-10", to: "2026-12-09" }));
  assert.throws(() => resolveReportRange({ month: "2026-12", from: "2026-02-30" }));
});

test("prefers costCenter.vendorProductDisplayName for style/product", async () => {
  const { resolveProductAttributes } = await import("./attributes");
  assert.deepEqual(
    resolveProductAttributes(
      {
        vendorProductDisplayName: "Custom Shape Acrylic Ornament",
        sizeValue: "3.93X3.93 INCHES",
        colorValue: null,
      },
      [{ label: "Choose Color Style", value: "Pink" }],
    ),
    {
      style: "Custom Shape Acrylic Ornament",
      size: "3.93X3.93 INCHES",
      color: "Pink",
    },
  );
});
