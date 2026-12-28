import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../seed.js';
import {transact,migrateState,publicState} from '../domain.js';
import {nextChannelEvent} from '../fulfillment.js';
import {withEdition} from '../edition.js';

function demo(edition){
  let s=createSeed(Date.now(),edition);
  const run=(type,args={})=>{
    const {state,result}=transact(s,{type,...args});
    s=state;
    return result;
  };
  const sku=id=>s.products.find(p=>p.id===id).skus[0];
  const line=id=>{
    const k=sku(id);
    return {productId:id,skuId:k.id,qty:1,price:k.price,quoteKey:k.quoteKey};
  };
  const buy=(ids,requestId='purchase')=>run('order.create',{items:ids.map(line),requestId,addressId:'address-demo'});
  return {get s(){return s;},run,sku,buy};
}

test('V1 只包含自营实物，不开放选品、活动或虚拟交付',()=>{
  const d=demo('v1'),view=publicState(d.s);
  assert.ok(view.products.every(p=>p.providerId==='platform'&&p.kind==='physical'));
  assert.ok(view.orderExamples.every(o=>o.kind==='physical'&&o.fulfillment==='platform'&&!o.couponId));
  assert.equal(view.channelOffers.length+view.ticketExamples.length+view.flashes.length,0);
  for(const cmd of ['product.importBatch','channel.mode','flash.save','coupon.claim','provider.toggle','product.batch']){
    assert.throws(()=>d.run(cmd),/本|未开放/);
  }
  assert.throws(()=>d.run('dictionary.save',{kind:'productType',entry:{subtype:'topup'}}),/实物/);
  assert.throws(()=>d.run('group.save',{group:{type:'video'}}),/普通分组/);
  assert.equal(withEdition('docs.html?view=technical#tasks','v1'),'/mail/docs.html?view=technical&edition=v1#tasks');
});

test('V1 认证复核，共用可用额，福利商城与自营订单独立，意图幂等',()=>{
  const d=demo('v1');
  d.s.balance=800;
  d.run('identity.set',{identity:'unverified'});
  assert.throws(()=>d.buy(['IP-BAG']),/认证/);
  d.run('identity.set',{identity:'verified'});
  const old=d.run('legacy.exchange',{requestId:'same'});
  assert.equal(d.run('legacy.exchange',{requestId:'same'}).id,old.id);
  assert.equal(d.s.balance,300);
  assert.equal(d.s.legacyOrders.length,1);
  assert.ok(!d.s.orders.some(o=>o.id===old.id));
  assert.throws(()=>d.buy(['IP-BAG']),/不足/);
  assert.equal(d.s.balance,300);
});

test('V1 扣豆未决时锁库存并防止另一入口超支，成功、失败均只处理一次',()=>{
  for(const outcome of ['success','failed']){
    const d=demo('v1');
    d.s.balance=1000;
    d.run('platform.mode',{mode:'timeout'});
    const before=d.sku('IP-BAG').stock;
    const {id:orderId}=d.buy(['IP-BAG','IP-NOTE']);
    assert.equal(d.s.orders[0].payment,'checking');
    assert.equal(d.sku('IP-BAG').reservedStock,1);
    d.run('order.resolve',{orderId,outcome:'unknown'});
    assert.throws(()=>d.run('legacy.exchange',{requestId:'during'}),/不足/);
    assert.throws(()=>d.run('order.cancel',{orderId}),/等待/);
    assert.equal(d.s.ledger.filter(r=>r.orderId===orderId).length,0);
    for(let i=0;i<2;i++)d.run('order.resolve',{orderId,outcome});
    assert.equal(d.s.ledger.filter(r=>r.orderId===orderId).length,outcome==='success'?1:0);
    assert.equal(d.s.balance,outcome==='success'?40:1000);
    assert.equal(d.sku('IP-BAG').reservedStock,0);
    assert.equal(d.sku('IP-BAG').stock,outcome==='success'?before-1:before);
  }
});

test('V1 部分退货按原价退豆，地址删除保留原单快照',()=>{
  const d=demo('v1');
  const {id:orderId}=d.buy(['IP-BAG','IP-NOTE']);
  d.run('address.delete',{id:'address-demo'});
  assert.equal(d.s.addresses.length,0);
  assert.equal(d.s.orders[0].address.id,'address-demo');
  d.run('order.ship',{orderId,carrier:'顺丰',tracking:'SFEXAMPLE'});
  d.run('pricing.publish',{ratio:40});
  const {id:afterId}=d.run('after.create',{orderId,skuId:d.sku('IP-BAG').id,qty:1,reason:'退回',requestId:'return'});
  d.run('after.approve',{afterId});
  d.run('after.return',{afterId,carrier:'中通',tracking:'ZTEXAMPLE'});
  d.run('after.refund',{afterId});
  assert.equal(d.s.balance,12860-380);
  assert.equal(d.s.orders[0].refunded,580);
  assert.equal(d.s.orders[0].status,'shipped');
});

test('V2 实物跨渠道拦截，第二渠道可履约，营销、原商城新单及批量操作受限',()=>{
  const d=demo('v2');
  assert.equal(d.s.flashes.length,0);
  assert.throws(()=>d.buy(['mug','partner-backpack']),/分开/);
  assert.throws(()=>d.buy(['video','mug']),/分开/);
  assert.throws(()=>d.run('coupon.claim'),/开放/);
  assert.throws(()=>d.run('legacy.exchange',{requestId:'old'}),/历史/);
  assert.throws(()=>d.run('provider.toggle'),/开放/);
  assert.throws(()=>d.run('product.importBatch',{skuIds:['XS-MUG-1','XS-LAMP-1']}),/一款/);
  d.buy(['partner-backpack']);
  assert.equal(d.s.orders[0].fulfillment,'partner');
  assert.match(d.s.orders[0].channelId,/^XS/);
});

test('V3 只允许同一供应商批量变更，暂停和移除后仍按原渠道完成查单、退款',()=>{
  const d=demo('v3');
  const providerId='partner',productIds=['partner-backpack','partner-mug'];
  const bulk=(operation,ids=productIds)=>d.run('product.batch',{providerId,operation,productIds:ids,expectedVersion:d.s.version});
  d.run('product.importBatch',{skuIds:['XS-MUG-1','XS-LAMP-1'],publish:true});
  assert.throws(()=>bulk('remove',['partner-mug','mug']),/分别/);
  bulk('unpublish');
  assert.equal(d.sku('partner-mug').onSale,false);
  bulk('publish');
  d.run('channel.mode',{mode:'timeout'});
  const {id:orderId}=d.buy(productIds);
  d.run('provider.toggle',{providerId,enabled:false});
  assert.throws(()=>d.buy(['partner-mug'],'new'),/失效/);
  bulk('remove');
  d.run('order.resolve',{orderId,outcome:'success'});
  const {id}=d.run('after.create',{orderId,skuId:d.sku('partner-mug').id,qty:1,reason:'退款',requestId:'return'});
  const after=()=>d.s.aftersales.find(a=>a.id===id);
  for(let i=0;i<2;i++){
    const queue={orders:d.s.orders.filter(o=>o.id===orderId),aftersales:[after()]};
    const {type,...args}=nextChannelEvent(queue,Date.now()+120000).action;
    assert.equal(args.afterId,id);
    d.run(type,args);
  }
  assert.equal(after().status,'refunded');
  assert.match(after().refundId,/^XS-RF/);
  assert.equal(d.s.balance,12860);
  assert.equal(d.s.orders[0].fulfillment,providerId);
  assert.equal(d.s.orders[0].status,'refunded');
});

test('V3 接续原有存档且多次升级不重复创建商品',()=>{
  const seed=createSeed();
  delete seed.edition;delete seed.providers;
  const s=migrateState(seed);
  assert.equal(s.edition,'v3');
  for(const key of ['orders','ledger','products','aftersales','flashes','balance'])assert.deepEqual(s[key],seed[key]);
  assert.equal(migrateState(s),s);
});
