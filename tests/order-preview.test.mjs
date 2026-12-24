import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed,createLegacySeed} from '../seed.js';
import {publicState,transact,migrateState} from '../domain.js';
import {nextChannelEvent,maigeTracking} from '../fulfillment.js';
import {customerText} from '../shop-copy.js';

test('新旧存档各提供八种只读示例，保持原订单、库存、流水和履约任务不变',()=>{
  const statuses=['confirming','pending_ship','shipped','processing','completed','refunded','failed','cancelled'];
  for(const seed of [createSeed,createLegacySeed]){
    const state=migrateState(seed());
    const before=structuredClone(state);
    const now=Date.now();
    const view=publicState(state);
    const samples=view.orderExamples;
    assert.deepEqual(samples.map(row=>row.status).sort(),[...statuses].sort());
    assert.equal(new Set(samples.map(row=>row.id)).size,statuses.length);
    assert.ok(samples.every(row=>row.isSample && row.uid===state.uid && !view.orders.some(o=>o.id===row.id)));
    assert.deepEqual(publicState(state).orderExamples,samples);
    assert.deepEqual(nextChannelEvent(view,now),nextChannelEvent(before,now));
    assert.deepEqual(state,before);
    const shipped=samples.find(o=>o.status==='shipped');
    assert.ok(shipped.shipment.events.length);
    assert.throws(()=>transact(state,{type:'order.receive',orderId:shipped.id}),/未找到兑换订单/);
    assert.throws(()=>transact(state,{type:'after.create',orderId:shipped.id,requestId:'test',reason:'退货'}),/未找到兑换订单/);
    const refunded=samples.find(o=>o.status==='refunded');
    assert.equal(refunded.refunded,refunded.total);
    assert.equal(samples.find(o=>o.status==='failed').payment,'released');
    assert.equal(samples.find(o=>o.status==='confirming').payment,'held');
    assert.deepEqual(state,before);
  }
});

test('两种履约方式在 H5 使用一致的物流、售后及退货地址文案',()=>{
  assert.equal(customerText('平台已登记发货 · 顺丰速运'), '商品已发货 · 顺丰速运');
  assert.equal(customerText('迈戈审核已通过（模拟回传）'),customerText('售后审核已通过'));
  assert.equal(customerText('迈戈演示退货仓，上海市浦东新区'),customerText('平台演示退货仓，上海市浦东新区'));
  const state=createSeed();
  const o=state.orders.find(o=>o.status==='pending_ship'&&o.fulfillment==='maige');
  const tracking=maigeTracking(o);
  const after=state.aftersales.find(a=>a.channelAfterId);
  const updated=transact(state,{type:'after.channelApprove',afterId:after.id,channelAfterId:after.channelAfterId,
    note:'迈戈已同意退货，请按地址寄回'}).state.aftersales.find(a=>a.id===after.id);
  assert.match(updated.returnAddress,/迈戈/);
  assert.match(updated.note,/迈戈/);
  for(const text of [updated.note,updated.returnAddress,...updated.timeline.map(row=>row.title),
    tracking.events[0].title,'已暂扣 30 豆，已向迈戈提交订单（模拟）','渠道响应超时，正在核对原单',
    '平台自营仓待发货','迈戈已收到寄回单号（模拟）','迈戈退款成功（模拟回传）']){
    assert.doesNotMatch(customerText(text),/迈戈|自营|渠道|第三方|回传/);
  }
});
