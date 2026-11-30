export type VpDeclaration = {
  orderItemId: string;
  declarationName: string;
  merchandiseCode: string;
};
export function vpSkuGroup(sku: string): string | null {
  const parts = sku.trim().split("-");
  if (parts.length < 3 || parts.some((part) => !part.trim())) return null;
  return /^[A-Za-z0-9]+$/.test(parts[1]) ? parts[1].toUpperCase() : null;
}
export type VpSkuMapping = {
  mappingType?: "SKU" | "GROUP";
  matchedKey?: string;
  skuCode: string;
  destinationCountryCode: string;
  declarationName: string;
  merchandiseCode: string;
};
export function isVpMerchandiseCode(code: string): boolean {
  return /^\d+(?:\.\d+)*$/.test(code) && /^\d{4,12}$/.test(code.replaceAll(".", ""));
}
export function normalizeVpMerchandiseCode(code: string): string | null {
  return isVpMerchandiseCode(code) ? code.replaceAll(".", "") : null;
}
export function vpDeclarationIssue(items: VpDeclaration[]): string | null {
  if (!items.length) return "Đơn chưa có sản phẩm để khai báo.";
  if (
    items.some(
      (i) =>
        !i.orderItemId ||
        !i.declarationName.trim() ||
        i.declarationName.trim().length > 200 ||
        /[\u0000-\u001f]/.test(i.declarationName),
    )
  )
    return "Nhập tên khai báo đúng hàng thực tế cho từng item (tối đa 200 ký tự).";
  if (items.some((i) => !isVpMerchandiseCode(i.merchandiseCode)))
    return "Mã merchandise/HS cần 4–12 chữ số, có thể ngăn cách bằng dấu chấm (ví dụ 3926.40.00.9).";
  if (new Set(items.map((i) => i.orderItemId)).size !== items.length)
    return "Trùng item trong khai báo.";
  if (new Set(items.map((i) => normalizeVpMerchandiseCode(i.merchandiseCode))).size > 1)
    return "Đơn có nhiều nhóm merchandise. Chưa thể gửi chung theo API VP hiện tại; cần kiểm tra cách đóng kiện.";
  return null;
}
