import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';

const bundle = await build({
  stdin: {
    contents: `import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {ShipOrderModal} from './src/components/orders/ShipOrderModal';
      const order = {id:'test', externalOrderId:'test', totalQuantity:1,
        recipientName:'Christina Mills!', destinationCountry:'US'};
      const detail = {recipientName:order.recipientName,
        recipientAddress:{line1:'123 Main St',city:'Boston',state:'MA',postalCode:'02108',country:'US'}, items:[]};
      window.submissions = [];
      createRoot(document.getElementById('root')).render(
        <ShipOrderModal order={order} detail={detail} onClose={()=>{}}
          onSubmit={value=>window.submissions.push(value)} />);`,
    resolveDir: process.cwd(), loader: 'tsx',
  },
  bundle: true, write: false, jsx: 'automatic',
  plugins: [{name:'mock-api', setup(builder) {
    builder.onResolve({filter:/^@\/lib\/api\/(carrier-accounts|shipment-automation)$/}, args => ({path:args.path, namespace:'mock'}));
    builder.onLoad({filter:/.*/, namespace:'mock'}, () => ({contents:`
      export const getCarrierAccounts = async () => [{id:'gke', displayName:'GKE test', carrierCode:'GKE_LOGISTICS', status:'ACTIVE', isDefault:true}];
      export const getTenantYunIossSetting = async () => ({status:'INACTIVE'});`}));
  }}],
});

const browser = await chromium.launch({channel:'msedge', headless:true});
try {
  const page = await browser.newPage();
  await page.route('**/*', route => route.abort());
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.getByRole('button', {name:'GKE Logistics', exact:true}).click();
  await page.getByRole('option', {name:/GKE test/}).waitFor({state:'attached'});
  const firstName = page.getByLabel('Tên (First name) *', {exact:true});
  const lastName = page.getByLabel('Họ (Last name) *', {exact:true});
  const submit = page.getByRole('button', {name:'Tạo vận đơn GKE Logistics', exact:true});
  assert.equal(await firstName.inputValue(), 'Christina');
  assert.equal(await lastName.inputValue(), 'Mills!');
  await firstName.fill('   ');
  assert.equal(await submit.isDisabled(), true);
  assert.equal(await firstName.getAttribute('aria-invalid'), 'true');
  await firstName.fill('Christina');
  await lastName.fill('');
  assert.equal(await submit.isDisabled(), true);
  await lastName.fill('Mills');
  assert.equal(await submit.isEnabled(), true);
  const street = page.getByLabel('Địa chỉ *', {exact:true});
  const city = page.getByLabel('Thành phố *', {exact:true});
  const state = page.getByLabel('Bang / Tỉnh', {exact:true});
  const zip = page.getByLabel('ZIP / Mã bưu chính', {exact:true});
  const country = page.getByLabel('Quốc gia (mã 2 chữ cái) *', {exact:true});
  assert.equal(await street.inputValue(), '123 Main St');
  assert.equal(await city.inputValue(), 'Boston');
  assert.equal(await state.inputValue(), 'MA');
  assert.equal(await zip.inputValue(), '02108');
  assert.equal(await country.inputValue(), 'US');
  for (const field of [street, city, country]) {
    const original = await field.inputValue();
    await field.fill('   ');
    assert.equal(await submit.isDisabled(), true);
    assert.equal(await field.getAttribute('aria-invalid'), 'true');
    await field.fill(original);
  }
  await country.fill('USA');
  assert.equal(await submit.isDisabled(), true);
  await country.fill('gb');
  assert.equal(await country.inputValue(), 'GB');
  await street.fill('10 Downing Street');
  await city.fill('London');
  await state.fill('');
  await zip.fill('');
  assert.equal(await submit.isEnabled(), true);
  await zip.fill('SW1A 2AA');
  await submit.click();
  const submissions = await page.evaluate(() => window.submissions);
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].carrierCode, 'GKE_LOGISTICS');
  assert.equal(submissions[0].carrierAccountId, 'gke');
  assert.equal(submissions[0].options.receiverFirstName, 'Christina');
  assert.equal(submissions[0].options.receiverLastName, 'Mills');
  assert.equal(submissions[0].options.receiverStreet, '10 Downing Street');
  assert.equal(submissions[0].options.receiverCity, 'London');
  assert.equal(submissions[0].options.receiverState, '');
  assert.equal(submissions[0].options.receiverZip, 'SW1A 2AA');
  assert.equal(submissions[0].options.receiverCountryCode, 'GB');
  for (const field of [street, city, state, zip, country]) assert.equal(await field.isDisabled(), true);
  assert.equal(await firstName.isDisabled(), true);
  assert.equal(await lastName.isDisabled(), true);
  assert.equal(await page.getByRole('button', {name:'Đang gửi đơn sang GKE Logistics...', exact:true}).isDisabled(), true);
  assert.deepEqual(errors, []);
  console.log('PASS: recipient name/address editable; required fields checked; corrected values submitted once to GKE flow.');
} finally {
  await browser.close();
}
