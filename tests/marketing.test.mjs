import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../seed.js';
import {transact,migrateState,publicState} from '../domain.js';
import {flashQuote,checkoutQuote,ticketStatus,batchStatus,flashStatus,refundEstimate} from '../marketing.js';
import {ledgerSummary} from '../ledger.js';

function setup(){
  let s=createSeed(),counter=0;
  function run(type,args={}){
    const {state,result}=transact(s,{type,...args});
    s=state;
    return result;
  }
  const row=(id,qty=1,n=0)=>{
    const k=s.products.find(p=>p.id===id).skus[n];
    return {productId:id,skuId:k.id,qty,price:k.price,quoteKey:k.quoteKey};
  };
  const quote=(items,choice)=>checkoutQuote(s,items,choice);
  function submit(items,q=quote(items),requestId='order'+(++counter)){
    return run('order.create',{items,requestId,addressId:'address-demo',couponId:q.couponId,promotionKey:q.key,account:'13800000000'}).id;
  }
  const claim=(batchId='CP-DEMO-01',requestId='claim'+(++counter))=>run('coupon.claim',{batchId,requestId}).id;
  function apply(o,i=0,qty=1){
    return run('after.create',{orderId:o.id,skuId:o.items[i].skuId,qty,reason:'测试',requestId:'return'+(++counter)}).id;
  }
  function settle(afterId){
    const a=s.aftersales.find(a=>a.id===afterId);
    const callback=!!a.channelAfterId;
    const args={afterId,channelAfterId:a.channelAfterId};
    run(callback?'after.channelApprove':'after.approve',args);
    if(a.requiresReturn)run('after.return',{afterId,carrier:'顺丰',tracking:'SFX'});
    run(callback?'after.channelRefund':'after.refund',{...args,refundId:'RF'+afterId,amount:a.amount});
  }
  return {run,row,quote,submit,claim,apply,settle,get s(){return s;}};
}

test('v6 存档升级不修改原订单、余额与库存，示例不参与活动或券统计',()=>{
  const s=createSeed();
  s.schemaVersion=6;
  for(const field of ['flashes','batches','tickets','participations'])delete s[field];
  const after=migrateState(s);
  assert.equal(after.schemaVersion,7);
  assert.deepEqual(after.orders,s.orders);
  assert.equal(after.balance,s.balance);
  assert.deepEqual(after.products,s.products);
  assert.equal(publicState(after).ticketExamples.length,3);
  assert.equal(after.tickets.length,0);
  assert.equal(after.participations.length,0);
  assert.equal(migrateState(after),after);
});

test('秒杀起止、重叠限制、提前结束、普通价变动及失效报价',()=>{
  const d=setup(),f=d.s.flashes[0],p=d.s.products.find(p=>p.id==='flask'),k=p.skus[0];
  assert.equal(flashStatus(f,Date.parse(f.start)-1),'未开始');
  assert.equal(flashQuote(d.s,p,k,Date.parse(f.start)).price,880);
  assert.equal(flashQuote(d.s,p,k,Date.parse(f.end)),null);
  const clone={...f,id:'',name:'副本'};
  assert.throws(()=>d.run('flash.save',{flash:clone,publish:true}),/重叠/);
  assert.throws(()=>d.run('flash.save',{flash:f,publish:true}),/不可修改/);
  const items=[d.row('flask')],q=d.quote(items);
  d.run('flash.end',{id:f.id});
  assert.equal(d.quote(items).total,1280);
  assert.throws(()=>d.submit(items,q),/重新确认/);
  d.run('flash.save',{flash:clone,publish:true});
  d.run('channel.sync',{skuId:k.id,basePrice:35});
  assert.equal(d.quote(items).total,700);
  d.run('channel.sync',{skuId:k.id,channelOnSale:false});
  assert.match(d.quote(items).error,/下架/);
});

test('同款多规格共享限购，整单禁券，暂扣后取消解锁，退款不恢复',()=>{
  const d=setup(),sku=d.row('flask'),other=d.row('flask',1,1),items=[sku,d.row('mug')];
  const coupon=d.claim();
  assert.match(d.quote([sku,other]).error,/同款/);
  assert.match(d.quote(items,coupon).error,/不可使用/);
  const q=d.quote(items);
  assert.equal(q.flashDiscount,400);
  assert.equal(q.total,1560);
  assert.equal(q.couponId,'');
  d.run('channel.mode',{mode:'timeout'});
  const orderId=d.submit(items,q,'first');
  assert.equal(d.submit(items,q,'first'),orderId);
  assert.equal(d.s.participations[0].status,'locked');
  assert.equal(d.quote([other],'').total,1280);
  d.run('order.cancel',{orderId});
  assert.equal(d.quote([other],'').total,880);
  d.submit([other]);
  const o=d.s.orders[0];
  assert.equal(o.total,880);
  assert.equal(o.items[0].channelPrice,64);
  assert.equal(d.s.ledger[0].flashDiscount,400);
  d.settle(d.apply(o));
  assert.equal(d.quote([sku],'').total,1280);
  assert.equal(d.s.participations.at(-1).status,'used');
});

test('限量按规格、每人次数按同款，跨 UID 共享活动限量',()=>{
  const d=setup();
  for(const i of d.s.flashes[0].items)Object.assign(i,{maxOrders:1,maxQty:3,limit:1});
  const lines=[d.row('flask'),d.row('flask',1,1)];
  d.submit(lines);
  assert.equal(d.s.participations.length,1);
  assert.equal(d.s.participations[0].qty,2);
  d.s.uid='100099';
  assert.equal(d.quote(lines).flashDiscount,0);
});

test('领券幂等和数量限制，已停发仍可用，优先最优和最早过期',()=>{
  const d=setup(),fixed=d.claim('CP-DEMO-01','once');
  assert.equal(d.claim('CP-DEMO-01','once'),fixed);
  assert.throws(()=>d.claim(),/限领/);
  d.run('coupon.add',{id:'CP-DEMO-01',quantity:10});
  d.run('coupon.stop',{id:'CP-DEMO-01'});
  assert.equal(batchStatus(d.s.batches[0],1),'停止领取');
  const pct=d.claim('CP-DEMO-02');
  const items=[d.row('headphones')];
  assert.equal(d.quote(items).couponId,pct);
  assert.equal(d.quote(items).couponDiscount,300);
  assert.equal(d.quote(items,fixed).couponDiscount,200);
  assert.equal(d.quote(items,'').couponDiscount,0);
  assert.equal(d.quote([d.row('mug')],fixed).error.includes('还差'),true);
  d.s.batches[0].useEnd=new Date(Date.now()+20000).toISOString();
  assert.equal(d.quote([d.row('topup')]).couponId,fixed);
});

test('锁券跨过有效期后，查单成功照原价核销，取消则过期，失败释放',()=>{
  for(const outcome of ['success','failed','cancel']){
    const d=setup(),ticket=d.claim(),items=[d.row('lamp')],q=d.quote(items);
    d.run('channel.mode',{mode:'timeout'});
    const orderId=d.submit(items,q);
    assert.equal(d.s.tickets[0].status,'locked');
    assert.throws(()=>d.submit(items,q),/使用中/);
    d.run('order.resolve',{orderId,outcome:'unknown'});
    if(outcome!=='failed')d.s.batches[0].useEnd=new Date(0).toISOString();
    if(outcome==='cancel')d.run('order.cancel',{orderId});
    else d.run('order.resolve',{orderId,outcome});
    assert.equal(ticketStatus(d.s.tickets[0],d.s.batches[0]),{success:'已使用',failed:'可使用',cancel:'已过期'}[outcome]);
    if(outcome==='success'){
      assert.equal(d.s.tickets[0].id,ticket);
      assert.equal(d.s.ledger[0].amount,-1280);
      assert.equal(d.s.ledger[0].delta,0);
      assert.equal(d.s.ledger[0].couponId,ticket);
      d.settle(d.apply(d.s.orders[0]));
      assert.equal(d.s.tickets[0].status,'used');
    }
  }
});

test('秒杀截止后查单仍按锁定价核销，重复回执不重复扣豆',()=>{
  const d=setup(),items=[d.row('flask')],balance=d.s.balance;
  d.run('channel.mode',{mode:'timeout'});
  const orderId=d.submit(items);
  d.run('flash.end',{id:d.s.flashes[0].id});
  assert.equal(d.quote(items).total,1280);
  d.run('order.resolve',{orderId,outcome:'unknown'});
  assert.equal(d.s.participations[0].status,'locked');
  for(let i=0;i<2;i++)d.run('order.resolve',{orderId,outcome:'success'});
  assert.equal(d.s.participations[0].status,'used');
  assert.equal(d.s.balance,balance-880);
  assert.equal(d.s.ledger.filter(x=>x.orderId===orderId&&x.kind==='debit').length,1);
});

test('无门槛 8.5 折取整，领完后追加，新券与旧券均可用且每单仅用一张',()=>{
  const d=setup();
  const batch={...d.s.batches[1],id:'',threshold:0,rate:8.5,quantity:1};
  const {id}=d.run('coupon.save',{batch,publish:true});
  const first=d.claim(id);
  assert.throws(()=>d.claim(id),/已领完/);
  assert.throws(()=>d.run('coupon.save',{batch:{...d.s.batches[0],rate:7},publish:true}),/不可修改/);
  d.run('coupon.add',{id,quantity:1});
  assert.throws(()=>d.claim(id),/限领/);
  d.s.uid='100299';
  const second=d.claim(id);
  assert.notEqual(first,second);
  d.run('channel.sync',{skuId:d.row('mug').skuId,basePrice:33.35});
  const items=[d.row('mug')],q=d.quote(items);
  assert.equal(q.couponId,second);
  assert.equal(q.originalTotal,667);
  assert.equal(q.couponDiscount,100);
  assert.equal(q.total,567);
  assert.match(d.quote(items,first).error,/不可用/);
});

test('按 1200 与 800 分摊 200，分两次退货按 1080 与 720 退回',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const d=setup();
  d.run('channel.sync',{skuId:d.row('lamp').skuId,basePrice:60});
  d.run('channel.sync',{skuId:d.row('mug').skuId,basePrice:40});
  d.claim();
  const orderId=d.submit([d.row('lamp'),d.row('mug')]);
  const o=d.s.orders[0];
  assert.deepEqual(o.items.map(i=>i.paid),[1080,720]);
  t.mock.timers.tick(31000);
  d.run('channel.refresh',{orderId});
  assert.equal(d.s.orders[0].status,'shipped');
  d.settle(d.apply(o,0));
  assert.equal(d.s.orders[0].refunded,1080);
  d.settle(d.apply(o,1));
  assert.equal(d.s.orders[0].refunded,1800);
  assert.equal(d.s.tickets[0].status,'used');
});

test('单件尾差、退货乱序、零豆退货不产生流水，整单仍可完成',()=>{
  const d=setup(),id='SP-DEMO-MUG',summary=ledgerSummary(d.s.ledger);
  d.s.batches[0].amount=9999;
  d.claim();
  const orderId=d.submit([d.row(id,3)]),o=d.s.orders[0];
  assert.equal(o.total,1);
  d.run('order.ship',{orderId,carrier:'顺丰',tracking:'SF1'});
  const first=d.apply(o);
  assert.equal(refundEstimate(d.s,o,o.items[0],1),0);
  const second=d.apply(o);
  d.settle(second);
  d.settle(first);
  assert.equal(d.s.orders[0].status,'shipped');
  d.settle(d.apply(o));
  assert.equal(d.s.orders[0].status,'refunded');
  assert.equal(d.s.ledger.filter(l=>l.orderId===orderId).length,2);
  assert.equal(ledgerSummary(d.s.ledger).net,summary.net);
  assert.equal(d.s.tickets[0].status,'used');
});
