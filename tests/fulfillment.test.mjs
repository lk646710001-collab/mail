import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../seed.js';
import {migrateState,publicState,transact} from '../domain.js';

test('旧存档清除兑换姓名，保留收货人和真实日志，并归属 UID',()=>{
  const s=createSeed();
  s.schemaVersion=4;
  const o=s.orders[0];
  delete o.uid;
  o.customer='旧账号';
  s.auditLog.push({id:'real-log'});
  const next=migrateState(s);
  assert.equal(next.orders[0].customer,undefined);
  assert.equal(next.orders[0].uid,next.uid);
  assert.deepEqual(next.orders[0].address,o.address);
  assert.deepEqual(next.auditLog,s.auditLog);
  const view=publicState(next);
  assert.equal(view.auditLog.filter(l=>l.isSample).length,22);
  assert.equal(view.auditLog.filter(l=>!l.isSample).length,1);
  assert.equal(next.balance,s.balance);
});

test('已移除商品的迈戈订单可按原单售后，自动退款不重复入账或回补渠道库存',()=>{
  let s=createSeed();
  const run=(type,args={})=>{
    const tx=transact(s,{type,...args});
    s=tx.state;
    return tx.result;
  };
  const o=s.orders.find(row=>row.fulfillment==='maige'&&row.status==='pending_ship');
  const {productId,skuId}=o.items[0];
  run('product.remove',{productId});
  const {id:afterId}=run('after.create',{orderId:o.id,reason:'取消',skuId,requestId:'cancel-1'});
  const after=()=>s.aftersales.find(row=>row.id===afterId);
  const stock=()=>s.products.find(p=>p.id===productId).stock;
  const before=stock(),balance=s.balance;
  assert.throws(()=>run('after.note',{afterId,note:'手工处理'}),/履约方/);
  assert.throws(()=>run('after.channelApprove',{afterId,channelAfterId:'wrong'}),/编号/);
  for(const target of ['approved','refunded']){
    after().updatedAt='2000-01-01T00:00:00.000Z';
    run('channel.poll');
    assert.equal(after().status,target);
  }
  run('channel.poll');
  assert.equal(s.balance,balance+o.total);
  assert.equal(stock(),before);
  const refunds=s.ledger.filter(l=>l.afterId===afterId);
  assert.equal(refunds.length,1);
  assert.equal(refunds[0].uid,o.uid);
  assert.equal(refunds[0].kind,'refund');
  assert.equal(refunds[0].amount,o.total);
});

test('自营手工发货，迈戈自动同步，物流刷新不干扰商品编辑',()=>{
  let s=createSeed();
  const version=s.version;
  const run=(type,args)=>{s=transact(s,{type,...args}).state;};
  const orderId=s.orders.find(o=>o.fulfillment==='platform'&&o.status==='pending_ship').id;
  run('order.ship',{orderId,carrier:'测试物流',tracking:'TEST123'});
  const get=()=>s.orders.find(o=>o.id===orderId);
  assert.equal(get().shipment.tracking,'TEST123');
  assert.throws(()=>run('channel.refresh',{orderId}),/没有迈戈物流/);
  run('order.receive',{orderId});
  assert.equal(get().shipment.events.length,2);
  const mid=s.orders.find(o=>o.fulfillment==='maige'&&o.status==='pending_ship').id;
  run('channel.refresh',{orderId:mid});
  const channel=()=>s.orders.find(o=>o.id===mid);
  assert.equal(channel().status,'shipped');
  assert.ok(channel().shipment.tracking);
  run('channel.refresh',{orderId:mid});
  assert.equal(channel().shipment.events.length,1);
  run('product.update',{productId:'mug',version,changes:{onSale:false}});
  assert.throws(()=>run('product.update',{productId:'mug',version,changes:{onSale:true}}),/已变化/);
});

test('渠道实扣保留带符号的交易金额，暂扣转实扣不重复减少可用余额',()=>{
  const s=createSeed(),p=s.products.find(p=>p.id==='mug'),sk=p.skus[0];
  const {state}=transact(s,{type:'order.create',requestId:'uid',addressId:s.addresses[0].id,
    items:[{productId:p.id,skuId:sk.id,price:sk.price,quoteKey:sk.quoteKey,qty:1}]});
  const [debit,hold]=state.ledger;
  assert.equal(debit.kind,'debit');
  assert.equal(debit.amount,-sk.price);
  assert.equal(debit.delta,0);
  assert.equal(hold.kind,'hold');
  assert.equal(hold.delta,-sk.price);
  assert.equal(debit.balance,s.balance-sk.price);
  assert.equal(debit.uid,state.orders[0].uid);
  assert.equal(debit.uid,hold.uid);
});
