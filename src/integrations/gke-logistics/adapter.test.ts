import assert from "node:assert/strict";
import test from "node:test";
import { mapCarrierErrorToAppError } from "@/modules/carrier/errors";
import { getShipmentIssue } from "@/shared/shipment-issue";
import type { CreateCarrierShipmentInput } from "@/modules/carrier/types";
import {
  createGkeLogisticsAdapter,
  fetchGkeLogisticsServices,
  getGkeLogisticsMissingFields,
} from "./adapter";

const config = {
  username: "test-user",
  password: "test-password",
  baseUrl: "https://order.gkelogistics.com/openapi/customer",
  serviceCode: "P10019",
  shipperAddressNum: "AD00000019",
  liveEnabled: true,
};

const shipmentInput = {
  tenantId: "tenant-1",
  shipmentId: "shipment-1",
  orderId: "order-1",
  externalOrderId: "merchant-order-1",
  carrierCode: "GKE_LOGISTICS",
  recipient: {
    name: "Alex Customer",
    phone: "+1 2025550100",
    email: "alex@example.test",
    line1: "123 Main Street",
    city: "Los Angeles",
    state: "CA",
    postalCode: "90001",
    country: "US",
  },
  items: [
    {
      shipmentItemId: "shipment-item-1",
      orderItemId: "item-1",
      sku: "SKU-1",
      name: "Bag",
      eName: "Bag",
      cName: "书包",
      quantity: 2,
      weight: 0.25,
      declaredValue: 20,
      currencyCode: "USD",
    },
    {
      shipmentItemId: "shipment-item-2",
      orderItemId: "item-2",
      sku: "SKU-2",
      name: "Wallet",
      eName: "Wallet",
      cName: "钱包",
      quantity: 1,
      weight: 0.1,
      declaredValue: 10,
      currencyCode: "USD",
    },
  ],
  metadata: {
    weight: 0.6,
    length: 25,
    width: 18,
    height: 10,
    hsCode: "420292",
  },
} satisfies CreateCarrierShipmentInput;

function context() {
  return {
    tenantId: "tenant-1",
    credentials: { source: "tenantCredential" as const, payload: config },
  };
}

test("GKE login rejection stops creation and never becomes a Fulfillment session error", async () => {
  for (const status of [200, 401, 403]) {
    const requests: string[] = [];
    const adapter = createGkeLogisticsAdapter({
      fetchImpl: async url => {
        requests.push(String(url));
        return Response.json({ success: false, code: 401, detail: "Wrong username or password" }, { status });
      },
    });
    await assert.rejects(adapter.createShipment(shipmentInput, context()), error => {
      const mapped = mapCarrierErrorToAppError(error);
      assert.equal(mapped.code, "CARRIER_ERROR");
      assert.equal(mapped.status, 502);
      assert.match(mapped.message, /GKE Logistics.*sai tên đăng nhập hoặc mật khẩu/i);
      const carrier = { message: mapped.message, ...(mapped.details as object) };
      assert.equal(getShipmentIssue({ carrierCode: "GKE_LOGISTICS", status: "FAILED_CREATE", metadata: { carrier } }), mapped.message);
      return true;
    });
    assert.deepEqual(requests, [`${config.baseUrl}/auth/login/`]);
  }
});

test("unrecognized GKE login failures omit the raw response and avoid blaming credentials", async () => {
  const adapter = createGkeLogisticsAdapter({
    fetchImpl: async () => Response.json({ success: false, msg: "private@example.test" }, { status: 403 }),
  });
  await assert.rejects(adapter.createShipment(shipmentInput, context()), error => {
    const mapped = mapCarrierErrorToAppError(error);
    assert.match(mapped.message, /đăng nhập.*GKE Logistics/i);
    assert.doesNotMatch(mapped.message + JSON.stringify(mapped.details), /private@|sai tên đăng nhập/i);
    return true;
  });
});

test("maps order creation to GKE parcel_list with nested item_list", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const adapter = createGkeLogisticsAdapter({
    fetchImpl: async (input, init) => {
      requests.push({ url: String(input), init });
      if (String(input).endsWith("auth/login/")) {
        return Response.json({ code: 200, success: true, data: { token: "mock-token" } });
      }
      return Response.json({
        code: 200,
        success: true,
        data: { order_num: "HGE123", tracking_num: "TRK123" },
      });
    },
  });

  const result = await adapter.createShipment(shipmentInput, context());
  const createRequest = requests[1];
  const body = JSON.parse(String(createRequest?.init?.body)) as Record<string, unknown>;
  const parcelList = body.parcel_list as Array<Record<string, unknown>>;
  const parcel = parcelList[0];
  const itemList = parcel?.item_list as Array<Record<string, unknown>>;

  assert.equal(requests[0]?.url, `${config.baseUrl}/auth/login/`);
  assert.equal(createRequest?.url, `${config.baseUrl}/order/create/`);
  assert.equal(body.customer_order_num, "merchant-order-1");
  assert.equal(body.service_code, "P10019");
  assert.deepEqual(body.shipper_info, { address_num: "AD00000019" });
  assert.equal((body.consignee_info as Record<string, unknown>).address, "123 Main Street");
  assert.equal((body.consignee_info as Record<string, unknown>).street, "");
  assert.equal(parcelList.length, 1);
  assert.equal(parcel?.weight, 0.6);
  assert.equal(parcel?.length, 25);
  assert.equal(itemList.length, 2);
  assert.equal(itemList[0]?.export_declared, "书包");
  assert.equal(itemList[0]?.import_declared, "Bag");
  assert.equal(itemList[0]?.export_hscode, "420292");
  assert.equal(itemList[0]?.qty, 2);
  assert.equal(result.carrierShipmentId, "HGE123");
  assert.equal(result.trackingNumber, "TRK123");
});

test("sends each recipient address line once", async () => {
  const adapter = createGkeLogisticsAdapter({
    fetchImpl: async (url, init) => {
      if (String(url).endsWith("auth/login/")) {
        return Response.json({ code: 200, success: true, data: { token: "mock-token" } });
      }
      const recipient = JSON.parse(String(init?.body)).consignee_info;
      assert.equal(recipient.address, "5 June St");
      assert.equal(recipient.street, "* SIDE DOOR *FRONT Door CLOSED (SAFETY)");
      assert.ok(recipient.address.length + recipient.street.length <= 64);
      return Response.json({ code: 200, success: true, data: { order_num: "MOCK" } });
    },
  });
  await adapter.createShipment({
    ...shipmentInput,
    recipient: { ...shipmentInput.recipient, line1: "5 June St", line2: "* SIDE DOOR *FRONT Door CLOSED (SAFETY)" },
  }, context());
});

test("sends the complete recipient name only once, including care-of details", async () => {
  for (const name of ["Ashleigh Strube c/o Rose Koval", "Alex", "Nguyễn Thị Mai"]) {
    let recipient: Record<string, unknown> | undefined;
    const adapter = createGkeLogisticsAdapter({
      fetchImpl: async (url, init) => {
        if (String(url).endsWith("auth/login/")) {
          return Response.json({ code: 200, success: true, data: { token: "mock-token" } });
        }
        recipient = JSON.parse(String(init?.body)).consignee_info;
        return Response.json({ code: 200, success: true, data: { order_num: "MOCK" } });
      },
    });
    await adapter.createShipment({ ...shipmentInput, recipient: { ...shipmentInput.recipient, name } }, context());
    assert.ok(recipient);
    assert.equal(recipient.full_name, name);
    assert.equal(Object.hasOwn(recipient, "first_name"), false);
    assert.equal(Object.hasOwn(recipient, "last_name"), false);
  }
});

test("uses 0.05 kg for a parcel with no recorded weight", async () => {
  const adapter = createGkeLogisticsAdapter({
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("auth/login/")) {
        return Response.json({ code: 200, success: true, data: { token: "mock-token" } });
      }
      const body = JSON.parse(String(init?.body));
      assert.equal(body.parcel_list[0].weight, 0.05);
      return Response.json({ code: 200, success: true, data: { order_num: "HGE123" } });
    },
  });
  const input = {
    ...shipmentInput,
    metadata: { ...shipmentInput.metadata, weight: null },
    items: shipmentInput.items.map((item) => ({ ...item, weight: null })),
  };

  assert.deepEqual(getGkeLogisticsMissingFields(input, config), []);
  await adapter.createShipment(input, context());
});

test("queries tracking by GKE order number and normalizes the vendor timezone", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const adapter = createGkeLogisticsAdapter({
    fetchImpl: async (input, init) => {
      requests.push({ url: String(input), init });
      if (String(input).endsWith("auth/login/")) {
        return Response.json({ code: 200, success: true, data: { token: "mock-token" } });
      }
      return Response.json({
        code: 200,
        success: true,
        data: [{
          order_num: "HGE123",
          tracking_num: "TRK123",
          track_code: "DLV",
          track_name_en: "Delivered",
          actual_time: "2025-11-21 21:00:45",
          timezone: "UTC +09:00",
          receive_country: "US",
          location: "Los Angeles",
          lm_track_description: "Delivered to recipient",
          delivery_carrier: "USPS",
        }],
      });
    },
  });

  const result = await adapter.getTracking({
    tenantId: "tenant-1",
    shipmentId: "shipment-1",
    carrierCode: "GKE_LOGISTICS",
    carrierShipmentId: "HGE123",
    trackingNumber: "TRK123",
  }, context());
  const queryBody = JSON.parse(String(requests[1]?.init?.body)) as Record<string, unknown>;

  assert.equal(requests[1]?.url, `${config.baseUrl}/query/track/`);
  assert.deepEqual(queryBody, { num_type: 2, num: "HGE123" });
  assert.equal(result.status, "DELIVERED");
  assert.equal(result.events[0]?.eventTime.toISOString(), "2025-11-21T12:00:45.000Z");
  assert.equal(result.events[0]?.location, "Los Angeles");
  assert.equal(result.provider?.carrierCode, "USPS");
});

test("preflight rejects unsupported multi-parcel and incomplete package dimensions", () => {
  const input = {
    ...shipmentInput,
    metadata: { weight: 0.6, packageCount: 2 },
  } satisfies CreateCarrierShipmentInput;
  const missing = getGkeLogisticsMissingFields(input, config);

  assert.ok(missing.includes("package.length"));
  assert.ok(missing.includes("package.width"));
  assert.ok(missing.includes("package.height"));
  assert.ok(missing.some((field) => field.startsWith("packageCount")));
});

test("fetches GKE service list using GET get/services/", async () => {
  const requests: Array<{ url: string; method?: string }> = [];
  const services = await fetchGkeLogisticsServices(
    {
      username: config.username,
      password: config.password,
      baseUrl: config.baseUrl,
    },
    async (input, init) => {
      requests.push({ url: String(input), method: init?.method });
      if (String(input).endsWith("auth/login/")) {
        return Response.json({ code: 200, success: true, data: { token: "mock-token" } });
      }
      return Response.json({
        code: 200,
        success: true,
        data: [
          { service_code: "P10019", service_name: "US Express" },
          { service_code: "P10023", service_name: "US Standard" },
        ],
      });
    },
  );

  assert.deepEqual(requests, [
    { url: `${config.baseUrl}/auth/login/`, method: "POST" },
    { url: `${config.baseUrl}/get/services/`, method: "GET" },
  ]);
  assert.deepEqual(services, [
    { serviceCode: "P10019", serviceName: "US Express" },
    { serviceCode: "P10023", serviceName: "US Standard" },
  ]);
});

test("requires shipperAddressNum or manual shipperInfo and sends flat AddressInfo", async () => {
  const missing = getGkeLogisticsMissingFields(shipmentInput, {
    username: config.username,
    password: config.password,
    baseUrl: config.baseUrl,
    serviceCode: config.serviceCode,
    liveEnabled: true,
  });
  assert.ok(missing.includes("shipperAddressNum or shipperInfo"));

  const bodies: Array<Record<string, unknown>> = [];
  const adapter = createGkeLogisticsAdapter({
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("auth/login/")) {
        return Response.json({ code: 200, success: true, data: { token: "mock-token" } });
      }
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ code: 200, success: true, data: { order_num: "HGE999" } });
    },
  });

  await adapter.createShipment(shipmentInput, {
    tenantId: "tenant-1",
    credentials: {
      source: "tenantCredential",
      payload: {
        username: config.username,
        password: config.password,
        baseUrl: config.baseUrl,
        serviceCode: config.serviceCode,
        liveEnabled: true,
        shipperInfo: JSON.stringify({
          fullName: "Warehouse A",
          phone: "13800138000",
          country: "CN",
          postcode: "518000",
          province: "GD",
          city: "Shenzhen",
          address: "101 Logistics Rd",
        }),
      },
    },
  });
  assert.deepEqual(bodies[0]?.shipper_info, {
    full_name: "Warehouse A",
    phone: "13800138000",
    mobile: "13800138000",
    country: "CN",
    postcode: "518000",
    province: "GD",
    city: "Shenzhen",
    address: "101 Logistics Rd",
  });
});
