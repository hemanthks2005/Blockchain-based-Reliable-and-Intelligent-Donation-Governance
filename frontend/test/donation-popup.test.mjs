import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from 'esbuild';

async function harness() {
  const state = []; let cursor = 0; let options; let closes = 0; let rejectPayment = false;
  const events = [];
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState: initial => { const index = cursor++; if (!(index in state)) state[index] = initial; return [state[index], value => { state[index] = value; }]; },
  };
  const service = {
    createRazorpayOrder: async () => ({ donationId: 'donation', orderId: 'order_fixture', keyId: 'test', amountInPaise: 100000 }),
    verifyRazorpayPayment: async () => { if (rejectPayment) throw new Error('Verification failed'); return { acknowledgement: { receiptNumber: 'RECEIPT', amount: 1000 } }; },
  };
  const output = await build({ entryPoints: ['src/components/common/DonationModal.jsx'], bundle: true, write: false, format: 'cjs', platform: 'node', define: { 'import.meta.env': '{}' }, plugins: [{ name: 'fixture-dependencies', setup(builder) {
    builder.onResolve({ filter: /^(react|.*donation\.service|.*AuthContext|.*CampaignVotePrompt)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'react' ? 'export default globalThis.fixture.React; export const useState=globalThis.fixture.React.useState;' : args.path.includes('donation.service') ? 'export default globalThis.fixture.service;' : args.path.includes('AuthContext') ? "export const useAuth=()=>({user:{id:'donor',role:'DONOR'}});" : 'export function CampaignVotePrompt() {}' }));
  } }] });
  const module = { exports: {} };
  const context = { module, exports: module.exports, fixture: { React, service }, console, CustomEvent: class { constructor(type) { this.type = type; } }, window: { Razorpay: function(value) { options = value; this.on = () => {}; this.open = () => {}; }, dispatchEvent: event => events.push(event.type) } };
  vm.runInNewContext(output.outputFiles[0].text, context);
  const render = (isOpen = true) => { cursor = 0; return module.exports.DonationModal({ isOpen, campaign: { id: 'campaign', title: 'Reading Corner' }, onClose: () => closes++ }); };
  const nodes = node => !node || typeof node !== 'object' ? [] : [node, ...(node.props?.children || []).flat(Infinity).flatMap(nodes)];
  const pay = async () => { const button = nodes(render()).find(n => n.type === 'button' && n.props.onClick?.name === 'handlePayWithRazorpay'); assert.ok(button); await button.props.onClick(); };
  return { render, nodes, pay, state, events, get options() { return options; }, get closes() { return closes; }, reject: () => { rejectPayment = true; } };
}

test('checkout cannot dismiss donation while payment is processing; late confirmation reveals vote without refresh', async () => {
  const h = await harness(); await h.pay();
  h.render().props.onClick(); assert.equal(h.closes, 0);
  await h.options.handler({ razorpay_payment_id: 'pay_fixture', razorpay_signature: 'fixture' });
  const popup = h.render(false);
  assert.ok(popup, 'late confirmation must reopen hidden dialog');
  const vote = h.nodes(popup).find(n => n.type?.name === 'CampaignVotePrompt');
  assert.equal(vote.props.campaignId, 'campaign');
  popup.props.onClick(); assert.equal(h.closes, 0, 'backdrop must not skip mandatory voting');
  assert.ok(!h.nodes(popup).some(n => n.props?.['aria-label'] === 'Close donation dialog'), 'close button must be hidden during voting');
  assert.deepEqual(h.events, ['bridge:donation-confirmed']);
  vote.props.onCompleteChange(true);
  const close = h.nodes(h.render()).find(n => n.props?.['aria-label'] === 'Close donation dialog');
  assert.ok(close, 'submitted review must show a close icon');
  vote.props.onDone(); assert.equal(h.state[0], 'acknowledgement');
  h.render().props.onClick(); assert.equal(h.closes, 1); assert.equal(h.render(false), null);
});

test('failed payment verification never opens voting or announces confirmation', async () => {
  const h = await harness(); h.reject(); await h.pay();
  await h.options.handler({ razorpay_payment_id: 'pay_fixture' });
  assert.equal(h.state[0], 'input'); assert.equal(h.events.length, 0);
  assert.ok(!h.nodes(h.render()).some(n => n.type?.name === 'CampaignVotePrompt'));
});
