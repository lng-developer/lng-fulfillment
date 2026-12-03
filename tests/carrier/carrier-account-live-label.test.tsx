import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CarrierAccountCard } from "../../src/components/settings/CarrierAccountCard";
import type { CarrierAccount } from "../../src/types/settings";

Object.assign(globalThis, { React });

const account: CarrierAccount = {
  id: "account", carrierCode: "VIETTEL_POST", displayName: "Account",
  status: "ACTIVE", isDefault: false, createdAt: "2026-01-01", updatedAt: "2026-01-01",
  credential: { id: "credential", credentialType: "VIETTEL_POST", keyPrefix: null, status: "ACTIVE", lastValidatedAt: null, expiresAt: null, updatedAt: "2026-01-01", safeConfig: { liveEnabled: true } },
};
const render = (value: CarrierAccount) => renderToStaticMarkup(<CarrierAccountCard account={value} role="OWNER" onEditAccount={() => {}} onManageCredential={() => {}} />);
assert.match(render(account), /LIVE MODE/);
assert.match(render({ ...account, credential: { ...account.credential!, safeConfig: { liveEnabled: false } } }), /sandbox/);
assert.match(render({ ...account, credential: { ...account.credential!, safeConfig: null } }), /unknown/i);
assert.match(render({ ...account, credential: null }), /Not configured/);
