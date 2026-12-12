import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "@playwright/test";

const bundle = await build({
  stdin: {
    contents: `import {createRoot} from "react-dom/client";
      import {ShipOrderModal} from "./src/components/orders/ShipOrderModal";
      const order = {id: "order-1", externalOrderId: "TEST-ORDER", status: "READY_TO_SHIP", totalQuantity: 1,
        recipientName: "Test Recipient", destinationCountry: "US"};
      const detail = {...order, recipientAddress: {line1: "123 Test Ave", city: "Boston", state: "MA", postalCode: "02108", country: "US"},
        items: [{id: "item-1", title: "Test shirt", quantity: 1, fulfillmentFiles: {front: "https://files.example.test/front.png"}}]};
      window.shipSubmissions = [];
      createRoot(document.getElementById("root")).render(<ShipOrderModal order={order} detail={detail}
        onClose={() => {}} onSubmit={value => window.shipSubmissions.push(value)} />);`,
    resolveDir: process.cwd(), loader: "tsx",
  },
  bundle: true, write: false, jsx: "automatic",
});

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage();
  const submissions = [];
  const origin = "http://fulfillment.test";
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' });
    if (url.pathname === "/api/orders/order-1/twinklprint") {
      if (route.request().method() === "GET") {
        return route.fulfill({ json: { success: true, data: { canCreate: true, requiredAccountId: null, submission: null,
          accounts: [{ id: "twinklprint-test", displayName: "Twinklprint Test", isDefault: true }] } } });
      }
      submissions.push(route.request().postDataJSON());
      return route.fulfill({ json: { success: true, data: { submission: { reference: "TP-order-1", state: "created",
        vendorStatus: "Test", estimatedCost: 12, message: null } } } });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto(origin);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const modal = page.getByRole("dialog");
  await modal.getByRole("button", { name: "Tạo vận đơn Viettel Post", exact: true }).waitFor();
  await modal.getByRole("button", { name: "GKE Logistics", exact: true }).click();
  await modal.getByRole("button", { name: "Tạo vận đơn GKE Logistics", exact: true }).waitFor();
  await modal.getByRole("button", { name: "Twinklprint", exact: true }).click();
  assert.equal(await modal.getByRole("button", { name: /Tạo vận đơn (Viettel Post|GKE Logistics)/ }).count(), 0);
  assert.equal(await modal.getByText("Thông số kiện hàng (Trọng lượng & kích thước)").count(), 0);
  await modal.getByRole("textbox", { name: "Dịch vụ giao hàng", exact: true }).fill("Standard");
  await modal.getByRole("textbox", { name: "SKU Twinklprint", exact: true }).fill("PRINT-SKU");
  await modal.getByRole("textbox", { name: "Kỹ thuật in", exact: true }).fill("DTG Print");
  await modal.getByRole("combobox", { name: "Mặt trước · File in", exact: true }).selectOption("front");
  await modal.getByRole("textbox", { name: "Mặt trước · Khổ in", exact: true }).fill("14x16");
  await modal.getByRole("button", { name: "Tạo đơn Twinklprint", exact: true }).click();
  await modal.getByText("Đã tạo trên Twinklprint", { exact: true }).waitFor();
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].action, "create");
  assert.equal(submissions[0].carrierAccountId, "twinklprint-test");
  assert.equal(submissions[0].items[0].frontSlot, "front");
  assert.deepEqual(await page.evaluate(() => window.shipSubmissions), []);
  console.log("PASS: Ship modal selects Twinklprint and routes one submission to the Twinklprint endpoint.");
} finally {
  await browser.close();
}
