export type ShippedItem = {
  orderNumber: string;
  sku: string | null;
  name: string | null;
  quantity: number;
  style: string | null;
  size: string | null;
  color: string | null;
};

export type ShippedProductRow = Omit<ShippedItem, "orderNumber"> & {
  orderNumbers: string[];
};

export type ShippedProductReport = {
  month: string;
  totalQuantity: number;
  rows: ShippedProductRow[];
  styles: string[];
  sizes: string[];
  colors: string[];
};
