import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../seed.js';
import {transact} from '../domain.js';

function setup(productId='mug'){
  let state=createSeed();
  const sku=()=>state.products.find(p=>p.id===productId).skus[0];
  function run(type,data={}){
    const tx=transact(state,{type,...data});
    state=tx.state;
    return tx.result;
  }
  const item=()=>({productId,skuId:sku().id,variant:sku().variant,price:sku().price,quoteKey:sku().quoteKey,qty:1});
  const buy=requestId=>run('order.create',{requestId,items:[item()],addressId:'address-demo'}).id;
  return {run,sku,buy,item,get state(){return state}};
}

test('超时按原单确认，重复成功不再次扣豆，查单不生成第二张订单',()=>{
  const d=setup('video'),{stock,price}=d.sku(),{balance,orders}=d.state;
  d.run('channel.mode',{mode:'timeout'});
  const id=d.buy('A');
  assert.equal(d.buy('A'),id);
  assert.equal(d.state.channelMode,'success');
  assert.equal(d.state.orders[0].delivery,null);
  d.run('order.resolve',{orderId:id,outcome:'unknown'});
  assert.equal(d.state.balance,balance-price);
  assert.equal(d.state.held,price);
  assert.equal(d.sku().stock,stock-1);
  d.run('order.resolve',{orderId:id,outcome:'success'});
  const {auditLog,ledger}=d.state;
  const code=d.state.orders[0].delivery.code;
  d.run('order.resolve',{orderId:id,outcome:'success'});
  assert.equal(d.state.held,0);
  assert.equal(d.state.orders.length,orders.length+1);
  assert.equal(d.state.orders[0].delivery.code,code);
  assert.equal(d.state.balance,balance-price);
  assert.equal(d.state.auditLog.length,auditLog.length);
  assert.equal(d.state.ledger.length,ledger.length);
  assert.throws(()=>d.run('order.resolve',{orderId:id,outcome:'failed'}),/已处理/);
});

test('明确失败释放库存与免疫豆，不能发货、申请售后或重复释放',()=>{
  const d=setup(),{balance}=d.state,{stock}=d.sku();
  d.run('channel.mode',{mode:'failed'});
  const orderId=d.buy('B');
  assert.equal(d.state.orders[0].status,'failed');
  assert.equal(d.state.held,0);
  assert.equal(d.state.balance,balance);
  assert.equal(d.sku().stock,stock);
  assert.throws(()=>d.run('order.channelShip',{orderId,carrier:'模拟',tracking:'1'}));
  assert.throws(()=>d.run('after.create',{orderId,...d.item(),requestId:'R',reason:'取消'}));
  d.run('order.resolve',{orderId,outcome:'failed'});
  assert.equal(d.state.balance,balance);
});

test('待确认时库存同步扣除占用，过期同步与旧报价无效，库存为零时不超卖',()=>{
  const d=setup(),{id:skuId}=d.sku(),old=d.item();
  d.run('channel.mode',{mode:'timeout'});
  const orderId=d.buy('C');
  d.run('channel.sync',{skuId,stock:2,basePrice:10});
  assert.equal(d.sku().stock,1);
  assert.throws(()=>d.run('order.create',{items:[old],requestId:'stale',addressId:'address-demo'}),/变动/);
  assert.throws(()=>d.run('channel.sync',{skuId,stock:10,expectedSyncAt:'2020-01-01'}),/已更新/);
  d.run('channel.sync',{skuId,stock:0});
  assert.throws(()=>d.buy('D'),/库存/);
  d.run('order.resolve',{orderId,outcome:'failed'});
  assert.equal(d.sku().stock,0);
});

test('渠道退款金额不符进入待核对，回执不能跨单复用，正确重试只退一次',()=>{
  const d=setup(),{price:amount}=d.sku(),{balance}=d.state;
  function after(n){
    const orderId=d.buy('Buy'+n);
    const {id:afterId}=d.run('after.create',{orderId,...d.item(),reason:'取消',requestId:'After'+n});
    assert.throws(()=>d.run('after.approve',{afterId}),/履约方/);
    d.run('after.channelApprove',{afterId,channelAfterId:d.state.aftersales[0].channelAfterId});
    return afterId;
  }
  const refundId='RF-1',afterId=after(1);
  const channelAfterId=d.state.aftersales[0].channelAfterId;
  d.run('after.channelRefund',{refundId,afterId,channelAfterId,amount:amount-1});
  assert.match(d.state.aftersales[0].refundIssue,/待核对/);
  assert.equal(d.state.balance,balance-amount);
  d.run('after.channelRefund',{refundId,afterId,channelAfterId,amount});
  assert.equal(d.state.aftersales[0].refundIssue,undefined);
  const {auditLog}=d.state;
  d.run('after.channelRefund',{refundId,afterId,channelAfterId,amount});
  assert.equal(d.state.balance,balance);
  assert.equal(d.state.auditLog.length,auditLog.length);
  assert.equal(d.state.auditLog[0].category,'退款');
  const second=after(2);
  assert.throws(()=>d.run('after.channelRefund',{refundId,afterId:second,amount,channelAfterId:d.state.aftersales[0].channelAfterId}),/关联其他/);
  assert.equal(d.state.balance,balance-amount);
});

test('只为生效的调价、上下架写入前后值，预览和重复设置不重复记日志',()=>{
  const d=setup();
  d.run('pricing.preview',{ratio:21});
  assert.equal(d.state.auditLog.length,0);
  d.run('pricing.publish',{ratio:21});
  assert.deepEqual(d.state.auditLog[0].changes[0],{label:'每元免疫豆',before:'20',after:'21'});
  d.run('product.update',{productId:'mug',changes:{onSale:false}});
  d.run('product.update',{productId:'mug',changes:{onSale:false}});
  assert.equal(d.state.auditLog.length,2);
  assert.equal(d.state.auditLog[0].category,'上下架');
  assert.ok(d.state.auditLog[0].changes.some(c=>c.before==='上架'&&c.after==='下架'));
});
