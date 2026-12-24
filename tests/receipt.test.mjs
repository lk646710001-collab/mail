import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../seed.js';
import {transact} from '../domain.js';
import {nextChannelEvent,receiptDelay,receiptDueAt} from '../fulfillment.js';
import {ledgerSummary,walletEntries} from '../ledger.js';

function fixture(){
  let state=createSeed();
  const run=(type,args={})=>{
    const tx=transact(state,{type,...args});
    state=tx.state;
    return tx.result;
  };
  const get=id=>state.orders.find(o=>o.id===id);
  const find=id=>state.aftersales.find(r=>r.id===id);
  const sku=id=>state.products.find(p=>p.id===id).skus[0];
  const buy=(id,qty,requestId)=>{
    const sk=sku(id);
    return run('order.create',{items:[{productId:id,skuId:sk.id,quoteKey:sk.quoteKey,price:sk.price,qty}],
      requestId,addressId:'address-demo'}).id;
  };
  return {run,get,find,sku,buy,get state(){return state}};
}

test('取消未确认订单只释放一次，取消后的回执不能覆盖终态，实扣不再减少可用库存',()=>{
  const d=fixture(),{balance}=d.state,start=d.sku('mug').stock;
  const ledger=ledgerSummary(d.state.ledger);
  const originalWallet=walletEntries(d.state);
  d.run('channel.mode',{mode:'timeout'});
  const orderId=d.buy('mug',2,'held');
  const stock=()=>{const sk=d.sku('mug');return [sk.onHandStock,sk.reservedStock,sk.stock]};
  assert.deepEqual(stock(),[start,2,start-2]);
  d.run('order.resolve',{orderId,outcome:'unknown'});
  assert.deepEqual(stock(),[start,2,start-2]);
  d.run('order.cancel',{orderId});
  assert.equal(d.run('order.cancel',{orderId}).changed,false);
  assert.equal(d.get(orderId).status,'cancelled');
  assert.deepEqual(stock(),[start,0,start]);
  assert.equal(d.state.balance,balance);
  assert.equal(d.state.held,0);
  assert.equal(d.state.ledger.filter(row=>row.orderId===orderId&&row.kind==='release').length,1);
  assert.deepEqual(ledgerSummary(d.state.ledger),ledger);
  assert.deepEqual(walletEntries(d.state),originalWallet);
  assert.throws(()=>d.run('order.resolve',{orderId,outcome:'success'}),/已处理/);
  d.run('channel.mode',{mode:'timeout'});
  const id=d.buy('mug',2,'complete');
  d.run('order.resolve',{orderId:id,outcome:'success'});
  assert.deepEqual(stock(),[start-2,0,start-2]);
  assert.equal(d.get(id).stockStatus,'deducted');
  assert.throws(()=>d.run('order.cancel',{orderId:id}),/无法取消/);
});

test('用户手动确认收货关闭所有未寄回申请，保留原备注与节点，不能重复退豆',()=>{
  const d=fixture(),orderId=d.buy('SP-DEMO-MUG',2,'local');
  d.run('order.ship',{orderId,carrier:'中通',tracking:'ZT-DEMO'});
  const apply=requestId=>d.run('after.create',{orderId,skuId:d.get(orderId).items[0].skuId,qty:1,requestId,reason:'退货'}).id;
  const id=apply('a');
  d.run('after.approve',{afterId:id,note:'同意退回'});
  const history=d.find(id).timeline;
  const other=apply('b');
  const balance=d.state.balance;
  assert.throws(()=>d.run('order.receive',{orderId,afterIds:[id]}),/进度有变化/);
  assert.equal(d.get(orderId).status,'shipped');
  d.run('order.receive',{orderId,afterIds:[id,other]});
  assert.equal(d.get(orderId).status,'completed');
  assert.equal(d.find(id).status,'closed');
  assert.equal(d.find(other).status,'closed');
  assert.deepEqual(d.find(id).timeline.slice(0,-1),history);
  assert.equal(d.find(id).note,'同意退回');
  assert.equal(d.state.balance,balance);
  assert.match(d.state.auditLog[0].target,new RegExp(id));
  assert.throws(()=>d.run('after.refund',{afterId:id}),/已关闭/);
  assert.equal(d.run('order.receive',{orderId}).changed,false);
});

test('待寄回可随确认收货关闭，寄回后必须完成验收退豆，关联售后不丢失',()=>{
  const d=fixture(),orderId='EX-DEMO-SP02',afterId='AS-DEMO-SP02';
  d.run('after.approve',{afterId});
  d.run('after.return',{afterId,carrier:'顺丰速运',tracking:'SF001'});
  assert.throws(()=>d.run('order.receive',{orderId}),/暂不能/);
  assert.equal(d.get(orderId).status,'shipped');
  assert.equal(d.find(afterId).status,'returned');
  d.run('after.refund',{afterId});
  assert.equal(d.get(orderId).status,'refunded');
  assert.equal(walletEntries(d.state)[0].amount,d.get(orderId).total);
  assert.ok(d.find(afterId).timeline.some(row=>row.title.includes('验收通过')));
});

test('仅自营发货满 168 小时自动完成，售后暂停，结束补跑，原发货时间不被更新覆盖',t=>{
  const d=fixture(),orderId='EX-DEMO-SP02',afterId='AS-DEMO-SP02';
  const due=Date.parse(receiptDueAt(d.get(orderId)));
  assert.equal(due,Date.parse(d.get(orderId).shipment.shippedAt)+receiptDelay);
  const maige=d.state.orders.find(o=>o.fulfillment==='maige'&&o.status==='shipped');
  assert.equal(receiptDueAt(maige),null);
  t.mock.timers.enable({apis:['Date'],now:due-1});
  assert.equal(d.run('order.autoReceive',{orderId}).changed,false);
  t.mock.timers.tick(1);
  assert.equal(d.run('order.autoReceive',{orderId}).changed,false);
  assert.equal(d.run('order.autoReceive',{orderId:maige.id}).changed,false);
  assert.equal(d.find(afterId).status,'requested');
  d.run('after.cancel',{afterId});
  assert.equal(receiptDueAt(d.get(orderId)),new Date(due).toISOString());
  assert.equal(d.run('order.autoReceive',{orderId:maige.id}).changed,false);
  for(let n=0;n<15&&d.get(orderId).status==='shipped';n++){
    assert.equal(nextChannelEvent(d.state).delay,0);
    d.run('channel.poll');
  }
  assert.equal(d.get(orderId).receiptMethod,'automatic');
  assert.equal(d.get(orderId).status,'completed');
  assert.equal(d.state.auditLog[0].actor,'商城系统');
  assert.equal(d.run('order.autoReceive',{orderId}).changed,false);
});
