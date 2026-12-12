import type { Prisma } from "@prisma/client";
import type { TwinklprintPayload } from "@/integrations/twinklprint/adapter";
import { AppError } from "@/shared/errors";
import { buildPortalFileLinks } from "@/shared/portal-file-links";

type SourceOrder = {
  recipientName: string | null;
  recipientPhone: string | null;
  recipientAddress: Prisma.JsonValue;
  destinationCountry: string | null;
  items: Array<{ id: string; quantity: number; fulfillmentFile: Prisma.JsonValue }>;
};

export function buildTwinklprintPayload(order: SourceOrder, reference: string, input: Record<string, unknown>): TwinklprintPayload {
  const shippingMethod = optionalText(input.shippingMethod, "Dịch vụ giao hàng", 100);
  const labelLink = optionalText(input.labelLink, "URL nhãn PDF", 4096);
  if (Boolean(shippingMethod) === Boolean(labelLink)) {
    invalid("Chọn một dịch vụ giao hàng hoặc nhập URL nhãn PDF.");
  }
  const fulfillment = labelLink
    ? { label_link: httpsUrl(labelLink, "URL nhãn PDF") }
    : { shipping_method: shippingMethod, ...recipient(order) };

  if (!Array.isArray(input.items) || !order.items.length || input.items.length !== order.items.length) {
    invalid("Cần khai báo thông tin in cho tất cả sản phẩm trong đơn.");
  }
  const lines = new Map(order.items.map((item) => [item.id, item]));
  const items = input.items.map((entry, index) => {
    const line = `Sản phẩm ${index + 1}`;
    const fields = asRecord(entry);
    const id = typeof fields.orderItemId === "string" ? fields.orderItemId : "";
    const item = lines.get(id);
    if (!item) invalid(`${line}: sản phẩm không thuộc đơn hoặc bị lặp.`);
    lines.delete(id);
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000) {
      invalid(`${line}: số lượng phải từ 1 đến 1000.`);
    }
    const files = buildPortalFileLinks(item.fulfillmentFile);
    const front = printSide(files, fields.frontSlot, fields.frontMockupSlot, fields.frontSize, `${line}, mặt trước`);
    const back = printSide(files, fields.backSlot, fields.backMockupSlot, fields.backSize, `${line}, mặt sau`);
    if (!front && !back) invalid(`${line}: chọn ít nhất một file in.`);
    return {
      sku: requiredText(fields.sku, `${line}, SKU Twinklprint`, 50).toUpperCase(),
      quantity: item.quantity,
      print_tech: requiredText(fields.printTech, `${line}, kỹ thuật in`, 100),
      ...(front ? { front_url: front.url, mockup_front_url: front.mockup, print_size_front: front.size } : {}),
      ...(back ? { back_url: back.url, mockup_back_url: back.mockup, print_size_back: back.size } : {}),
    };
  });

  return { OrderId: reference, ...fulfillment, items };
}

function recipient(order: SourceOrder) {
  const address = asRecord(order.recipientAddress);
  const names = requiredText(order.recipientName, "Tên người nhận", 101).split(/\s+/);
  const country = requiredText(address.country ?? order.destinationCountry, "Mã quốc gia", 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) invalid("Mã quốc gia phải gồm hai chữ cái.");
  const postalCode = requiredText(address.postalCode, "Mã bưu chính", 30);
  if (country === "US" && !/^\d{5}(-\d{4})?$/.test(postalCode)) invalid("ZIP Mỹ phải có dạng 12345 hoặc 12345-6789.");

  return {
    FirstName: requiredText(names[0], "Tên người nhận", 50),
    LastName: optionalText(names.slice(1).join(" "), "Họ người nhận", 50),
    Phone: requiredText(order.recipientPhone, "Số điện thoại người nhận", 50),
    AddressLine1: requiredText(address.line1, "Địa chỉ dòng 1", 50),
    AddressLine2: optionalText(address.line2, "Địa chỉ dòng 2", 50),
    City: requiredText(address.city, "Thành phố", 100),
    StateOrRegion: requiredText(address.state, "Bang hoặc vùng", 100),
    Zip: postalCode,
    CountryCode: country,
  };
}

function printSide(files: Record<string, string>, slotValue: unknown, mockupValue: unknown, sizeValue: unknown, name: string) {
  const slot = optionalText(slotValue, `${name}, file in`, 200);
  const mockupSlot = optionalText(mockupValue, `${name}, mockup`, 200);
  const size = optionalText(sizeValue, `${name}, khổ in`, 100);
  if (!slot) {
    if (size || mockupSlot) invalid(`${name}: chọn file in trước khi nhập khổ in hoặc mockup.`);
    return undefined;
  }
  if (!size) invalid(`${name}: cần nhập khổ in.`);
  return { url: fileUrl(slot), mockup: mockupSlot ? fileUrl(mockupSlot) : undefined, size };

  function fileUrl(key: string) {
    if (!Object.hasOwn(files, key)) invalid(`${name}: file đã chọn không thuộc sản phẩm này.`);
    return httpsUrl(files[key], `${name}, URL file`);
  }
}

function httpsUrl(value: string, name: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return invalid(`${name} phải là URL HTTPS hợp lệ.`);
  }
  if (url.protocol !== "https:" || url.username || url.password) invalid(`${name} phải là URL HTTPS hợp lệ.`);
  return url.href;
}

function requiredText(value: unknown, name: string, maxLength: number): string {
  return optionalText(value, name, maxLength) ?? invalid(`${name} là bắt buộc.`);
}

function optionalText(value: unknown, name: string, maxLength: number): string | undefined {
  if (value == null || value === "") return undefined;
  if (typeof value !== "string" || value.trim().length > maxLength) invalid(`${name} không hợp lệ.`);
  return value.trim() || undefined;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function invalid(message: string): never {
  throw new AppError("VALIDATION_ERROR", message, 400);
}
