import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeed } from '../seed.js';
import { migrateState, transact } from '../domain.js';

const spec={variant:'白色',basePrice:12.34,stock:10,minQty:1,onSale:true};
const product={name:'自营瓷杯',category:'居家生活',sort:1,skus:[spec]};
const line=(p,sk=p.skus[0])=>({
  productId:p.id,skuId:sk.id,qty:1,variant:sk.variant,price:sk.price,quoteKey:sk.quoteKey
});
function demo(){
  let state=createSeed();
  function run(type,data){
    const tx=transact(state,{type,...data});
    state=tx.state;
    return tx.result;
  }
  const {id}=run('product.save',{product});
  return {run,get state(){return state},get cup(){return state.products.find(p=>p.id===id)}};
}
const order=(...items)=>({items,requestId:'test-order',addressId:'address-demo'});

test('两种来源按规格、类目、全站规则依次取值，先舍入分再换算单件豆数',()=>{
  const d=demo(),sku=d.cup.skus[0].id;
  assert.equal(d.cup.price,247);
  const args={ratio:21,globalRule:{mode:'fixed',value:1},categoryRules:{居家生活:{mode:'percent',value:10}}};
  d.run('pricing.preview',args);
  assert.equal(d.cup.price,247);
  d.run('pricing.publish',args);
  assert.equal(d.cup.skus[0].salePrice,13.57);
  assert.equal(d.cup.price,285);
  assert.equal(d.state.products.find(p=>p.id==='flask').price,1479);
  d.run('pricing.publish',{skuRules:{[sku]:{mode:'fixed',value:2}}});
  assert.equal(d.cup.price,302);
  assert.throws(()=>d.run('product.update',{productId:d.cup.id,changes:{price:1}}));
});

test('拒绝无效规格、无库存发布、跨标签页过期编辑及失效报价',()=>{
  const d=demo(),version=d.state.version;
  const save=skus=>d.run('product.save',{product:{...product,skus}});
  assert.throws(()=>save([spec,spec]),/重复/);
  assert.throws(()=>save([{...spec,basePrice:0}]),/基价/);
  assert.throws(()=>save([{...spec,stock:0}]),/无法上架/);
  const stale=order(line(d.cup));
  const edited={...d.cup,skus:[{...d.cup.skus[0],variant:'绿色'}]};
  d.run('product.save',{version,product:edited});
  assert.throws(()=>d.run('product.save',{version,product:edited}),/数据已变化/);
  assert.throws(()=>d.run('order.create',stale),/变动/);
  d.run('product.update',{productId:d.cup.id,changes:{onSale:false}});
  assert.throws(()=>d.run('order.create',order(line(d.cup))),/已下架/);
});

test('按履约方分单，自营扣库存和重复提交只执行一次，调价后按成交快照退豆',()=>{
  const d=demo(),before=d.state.balance;
  const item=line(d.cup),other=line(d.state.products.find(p=>p.id==='flask'));
  assert.throws(()=>d.run('order.create',order(item,other)),/分开结算/);
  const payload=order(item);
  const {id:orderId}=d.run('order.create',payload);
  assert.equal(d.run('order.create',payload).id,orderId);
  assert.equal(d.state.orders[0].channelId,null);
  assert.equal(d.state.balance,before-247);
  assert.equal(d.cup.stock,9);
  assert.throws(()=>d.run('order.channelShip',{orderId}),/履约方/);
  d.run('pricing.publish',{ratio:30});
  const {id:afterId}=d.run('after.create',{orderId,...item,reason:'取消',requestId:'after-1'});
  d.run('after.approve',{afterId});
  assert.throws(()=>d.run('after.channelRefund',{afterId}),/履约方/);
  d.run('after.refund',{afterId});
  d.run('after.refund',{afterId});
  assert.equal(d.state.balance,before);
  assert.equal(d.cup.stock,10);
  assert.equal(d.state.orders[0].refunded,247);
});

test('迈戈选品保留渠道映射和独立计价基价，渠道停售拦截，清除覆盖后恢复跟随',()=>{
  const d=demo(),skuId='MG-FLASK-MINI-001';
  d.run('product.importBatch',{skuIds:[skuId],publish:true});
  const selected=()=>d.state.products.find(p=>p.id==='flask-mini');
  function override(baseOverride){
    const p=selected();
    d.run('product.save',{product:{...p,skus:[{...p.skus[0],baseOverride}]}});
  }
  override(50);
  d.run('channel.sync',{skuId,basePrice:48,channelOnSale:false});
  assert.equal(selected().price,1000);
  assert.throws(()=>d.run('order.create',order(line(selected()))),/停售/);
  d.run('channel.sync',{skuId,channelOnSale:true});
  const {id:orderId}=d.run('order.create',order(line(selected())));
  const o=d.state.orders[0];
  assert.equal(o.fulfillment,'maige');
  assert.ok(o.channelId);
  assert.equal(o.items[0].channelSkuId,skuId);
  assert.equal(o.items[0].channelPrice,48);
  assert.equal(o.items[0].basePrice,50);
  assert.throws(()=>d.run('order.ship',{orderId}),/只能同步/);
  assert.throws(()=>d.run('order.channelShip',{orderId,carrier:'顺丰',tracking:'DEMO1'}),/不可手填/);
  override(null);
  assert.equal(selected().price,960);
  assert.equal(d.state.orders[0].total,1000);
});

test('旧版存档升级保留历史订单与账户，取消人工豆价覆盖',()=>{
  const s=createSeed();
  s.schemaVersion=2;
  s.products[0].skus[0].legacyPrice=9;
  const upgraded=migrateState(s);
  assert.equal(upgraded.schemaVersion,7);
  assert.equal(upgraded.balance,s.balance);
  assert.deepEqual(upgraded.orders,s.orders);
  assert.equal(upgraded.products[0].skus[0].legacyPrice,undefined);
  assert.equal(upgraded.products[0].skus[0].price,1280);
});
