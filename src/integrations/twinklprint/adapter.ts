import type { TwinklprintSubmission } from "@/shared/twinklprint";

const BASE_URL = "https://pubapi.twinklprint.com/api/v4";

export type TwinklprintPayload = {
  OrderId: string;
  shipping_method?: string;
  label_link?: string;
  FirstName?: string;
  LastName?: string;
  Phone?: string;
  AddressLine1?: string;
  AddressLine2?: string;
  City?: string;
  StateOrRegion?: string;
  Zip?: string;
  CountryCode?: string;
  items: Array<{
    sku: string;
    quantity: number;
    print_tech: string;
    front_url?: string;
    mockup_front_url?: string;
    print_size_front?: string;
    back_url?: string;
    mockup_back_url?: string;
    print_size_back?: string;
  }>;
};

export type TwinklprintRemoteOrder = {
  vendorId: string;
  vendorStatus: TwinklprintSubmission["vendorStatus"];
  estimatedCost: number | null;
};

export class TwinklprintRequestError extends Error {
  constructor(readonly status: number | null) {
    super("Twinklprint request failed.");
  }
}

export function createTwinklprintAdapter(token: string, fetchImpl = fetch) {
  async function request(path: string, body?: TwinklprintPayload) {
    try {
      const response = await fetchImpl(`${BASE_URL}${path}`, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) throw new TwinklprintRequestError(response.status);

      const envelope = record(await response.json());
      const data = record(envelope?.data);
      if (!data || typeof envelope?.statusCode !== "number" || envelope.statusCode < 200 || envelope.statusCode >= 300) {
        throw new TwinklprintRequestError(null);
      }
      return data;
    } catch (error) {
      if (error instanceof TwinklprintRequestError) throw error;
      throw new TwinklprintRequestError(null);
    }
  }

  return {
    async createOrder(payload: TwinklprintPayload): Promise<TwinklprintRemoteOrder> {
      const data = await request("/orders/single_order", payload);
      return parseOrder(data, payload.OrderId, false);
    },
    async findOrder(reference: string): Promise<TwinklprintRemoteOrder | null> {
      try {
        const data = await request(`/orders/${encodeURIComponent(reference)}`);
        return parseOrder(data, reference, true);
      } catch (error) {
        if (error instanceof TwinklprintRequestError && error.status === 404) return null;
        throw error;
      }
    },
  };
}

function parseOrder(data: Record<string, unknown>, reference: string, detail: boolean): TwinklprintRemoteOrder {
  const vendorId = data.id;
  if (
    (detail ? data.OrderId : data.order_id) !== reference ||
    typeof vendorId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(vendorId)
  ) {
    throw new TwinklprintRequestError(null);
  }
  const status = data.Status;
  const vendorStatus = status === "New" || status === "Test" || status === "Confirmed" ||
    status === "Producing" || status === "Shipped" ? status : null;
  const amount = detail ? data.total : data.cost;
  return {
    vendorId,
    vendorStatus,
    estimatedCost: typeof amount === "number" && Number.isFinite(amount) && amount >= 0 ? amount : null,
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
