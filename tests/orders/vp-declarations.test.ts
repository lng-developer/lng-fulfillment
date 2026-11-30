import assert from "node:assert/strict";
import { vpDeclarationIssue } from "@/shared/vp-declarations";
import { validateShipOrderInput } from "@/modules/shipment/validation";
const item = {
  orderItemId: "item1",
  declarationName: "Wooden ornament",
  merchandiseCode: "442199",
};
assert.equal(vpDeclarationIssue([item]), null);
assert.ok(vpDeclarationIssue([{ ...item, declarationName: "" }]));
assert.ok(vpDeclarationIssue([{ ...item, merchandiseCode: "" }]));
assert.ok(
  vpDeclarationIssue([
    item,
    { ...item, orderItemId: "item2", merchandiseCode: "610910" },
  ]),
);
assert.equal(
  vpDeclarationIssue([
    item,
    { ...item, orderItemId: "item2", declarationName: "Wooden sign" },
  ]),
  null,
);
const parsed = validateShipOrderInput("order", {options:{vpDeclarations:[item]}});
assert.deepEqual(parsed.options?.vpDeclarations,[item]);
for (const invalid of [null, {}, [], [{...item,declarationName:123}], [item,item], Array(51).fill(item)]) {
  assert.throws(()=>validateShipOrderInput("order",{options:{vpDeclarations:invalid}}));
}
console.log(
  "PASS VP declarations: missing, mixed, duplicate validation; no guessed categories",
);

for (const merchandiseCode of ["3926.40.00.9", "6109100004", "1234.5678.9012"]) {
  assert.equal(vpDeclarationIssue([{...item,merchandiseCode}]),null);
}
for (const merchandiseCode of ["3926..40", ".3926", "3926.", "3926.4A", "12.3", "1234567890123", "3926/40", "3926 40"]) {
  assert.ok(vpDeclarationIssue([{...item,merchandiseCode}]), merchandiseCode);
}

assert.equal(vpDeclarationIssue([{ ...item, merchandiseCode: "3926.40.00.90" }, { ...item, orderItemId: "item2", merchandiseCode: "3926400090" }]), null);
