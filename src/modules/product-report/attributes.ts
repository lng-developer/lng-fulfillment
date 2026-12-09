import type { PortalCustomizationOption } from "@/modules/order/types";

const NON_PRODUCT_MODIFIER =
  /\b(font|text|letter|name|border|line|stroke|outline|shadow|background|bg|icon|graphic|print|ink|thread|ribbon|button|zipper)\b/i;

const STYLE_EXACT =
  /^(style|shirt\s*style|product\s*style|apparel\s*style|garment\s*style|material|fabric|chất\s*liệu)$/i;
const STYLE_FALLBACK = /\b(style|material|fabric)\b|chất\s*liệu/i;

const SIZE_EXACT =
  /^(size|shirt\s*size|product\s*size|apparel\s*size|garment\s*size|kích\s*(thước|cỡ))$/i;
const SIZE_FALLBACK = /\bsize\b|kích\s*(thước|cỡ)/i;

const COLOR_EXACT =
  /^(colou?r|shirt\s*colou?r|product\s*colou?r|apparel\s*colou?r|garment\s*colou?r|màu(\s*sắc)?)$/i;
const COLOR_FALLBACK = /colou?r|màu/i;

function pickOption(
  options: PortalCustomizationOption[],
  exact: RegExp,
  fallback: RegExp,
  exclude?: RegExp,
): string | null {
  const exactMatch = options.find((o) => exact.test(o.label.trim()));
  if (exactMatch) return exactMatch.value.trim() || null;

  const fallbackMatch = options.find(
    (o) =>
      !NON_PRODUCT_MODIFIER.test(o.label) &&
      !(exclude && exclude.test(o.label)) &&
      fallback.test(o.label),
  );
  return fallbackMatch?.value.trim() || null;
}

/** Prefer cost-center vendor product/size/color; fall back to product-level customization options. */
export function resolveProductAttributes(
  costCenter: {
    vendorProductDisplayName?: string | null;
    sizeValue: string | null;
    colorValue: string | null;
  } | null,
  options: PortalCustomizationOption[],
) {
  return {
    style:
      costCenter?.vendorProductDisplayName?.trim() ||
      pickOption(options, STYLE_EXACT, STYLE_FALLBACK, /colou?r|màu|\bsize\b/i),
    size: costCenter?.sizeValue ?? pickOption(options, SIZE_EXACT, SIZE_FALLBACK),
    color: costCenter?.colorValue ?? pickOption(options, COLOR_EXACT, COLOR_FALLBACK),
  };
}
