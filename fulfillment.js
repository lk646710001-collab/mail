// This static demo has one wallet. The production UID comes from the authenticated session.
export const demoUid='100086';
export const activeAfter = a => !['cancelled','closed','refunded','rejected'].includes(a.status);
export const canCloseOnReceipt = a => ['requested','awaiting_return'].includes(a.status)
  && !a.refundIssue && !a.tracking;
export const receiptDelay=7*24*60*60*1000;
export function receiptDueAt(o){
  if(o.fulfillment!=='platform'||o.kind!=='physical'||!o.shipment)return null;
  const start=o.shipment.shippedAt||o.shipment.events?.[0]?.time||o.shipment.updatedAt;
  return Number.isFinite(Date.parse(start))?new Date(Date.parse(start)+receiptDelay).toISOString():null;
}

// stock is available-to-sell. Legacy variants can share one inventory pool.
export function updateStockSummary(s){
  const held=new Map();
  for(const o of s.orders){
    if(o.status!=='confirming')continue;
    for(const item of o.items) held.set(item.skuId,(held.get(item.skuId)||0)+item.qty);
  }
  const pools=new Map();
  for(const p of s.products)for(const sk of p.skus){
    if(sk.poolId)pools.set(sk.poolId,(pools.get(sk.poolId)||0)+(held.get(sk.id)||0));
  }
  for(const p of s.products)for(const sk of p.skus){
    sk.reservedStock=(sk.poolId?pools.get(sk.poolId):held.get(sk.id))||0;
    const available=sk.poolId?s.stockPools[sk.poolId]:sk.stock;
    sk.onHandStock=available+Math.max(0,sk.reservedStock-(sk.stockShortfall||0));
  }
}

export function migrateFulfillment(s){
  s.uid ||= demoUid;
  s.demoStartedAt ??= Date.now();
  const orders=new Map(s.orders.map(o=>[o.id,o]));
  for(const o of s.orders){
    o.uid ||= s.uid;
    o.stockStatus ||= o.status==='confirming'?'held':['failed','cancelled'].includes(o.status)?'released':'deducted';
    delete o.customer;
    if(o.shipment&&!o.shipment.events){
      const sent=o.timeline.find(row=>/发出|发货/.test(row.title))?.time||o.createdAt;
      const events=[{time:sent,title:o.shipment.carrier+' 已揽收'}];
      if(o.status==='completed')events.push({time:o.updatedAt,title:'已签收'});
      Object.assign(o.shipment,{events,updatedAt:events.at(-1).time});
    }
    if(o.shipment && o.fulfillment==='platform'){
      o.shipment.shippedAt ||= o.shipment.events[0]?.time||o.shipment.updatedAt;
    }
  }
  for(const r of s.aftersales){
    const o=orders.get(r.orderId);
    r.uid ||= o?.uid||s.uid;
    if(o?.fulfillment==='maige')r.channelAfterId ||= 'MG-AS-'+r.id;
  }
  for(const l of s.ledger){
    const o=orders.get(l.orderId);
    l.uid ||= o?.uid||s.uid;
    l.kind ||= !l.orderId?'opening':l.afterId?'refund':l.title.includes('释放')?'release':
      l.title.startsWith('兑换暂扣')?'hold':'debit';
    l.amount ??= l.kind==='debit'&&l.delta===0&&o?-o.total:l.delta;
    l.held ??= 0;
  }
}

// The same browser scheduler wakes for simulated callbacks and platform order deadlines.
export function nextChannelEvent(s,now=Date.now()){
  const pending=[];
  const add=(origin,seconds,action)=>pending.push({at:Date.parse(origin)+seconds*1000,action});
  for(const r of s.aftersales){
    if(!r.channelAfterId||r.refundIssue)continue;
    const base={afterId:r.id,channelAfterId:r.channelAfterId};
    if(r.status==='requested')add(r.updatedAt,5,{...base,type:'after.channelApprove',note:r.requiresReturn?'迈戈已同意退货，请按地址寄回':'迈戈已同意取消订单'});
    if(['approved','returned'].includes(r.status))add(r.updatedAt,6,{...base,type:'after.channelRefund',
      refundId:'MG-RF-'+r.id,amount:r.amount,note:r.requiresReturn?'迈戈已签收退件并确认退款':'迈戈已完成退款'});
  }
  for(const o of s.orders){
    if(o.fulfillment==='platform'&&o.status==='shipped'){
      const due=receiptDueAt(o);
      if(due&&!s.aftersales.some(r=>r.orderId===o.id&&activeAfter(r)))
        add(due,0,{type:'order.autoReceive',orderId:o.id});
    }
    if(o.fulfillment!=='maige'||!o.channelId)continue;
    if(o.kind==='recharge'&&o.status==='processing'&&!o.delivery)
      add(o.updatedAt,8,{type:'order.deliver',orderId:o.id,outcome:'success'});
    if(o.kind!=='physical')continue;
    if(o.status==='pending_ship'&&!s.aftersales.some(r=>r.orderId===o.id&&activeAfter(r)))
      add(o.updatedAt,30,{type:'channel.refresh',orderId:o.id});
    if(o.status==='shipped'&&o.shipment?.events.length<3)
      add(o.shipment.updatedAt,12,{type:'channel.refresh',orderId:o.id});
  }
  const next=pending.sort((a,b)=>a.at-b.at)[0];
  return next?{delay:Math.max(0,next.at-now),action:next.action}:null;
}

export function maigeTracking(o){
  const now=Date.now(),time=new Date(now).toISOString();
  if(o.status==='pending_ship'&&now-Date.parse(o.updatedAt)>=30000){
    return {carrier:'顺丰速运',tracking:'SF'+o.channelId.slice(2),updatedAt:time,
      events:[{time,title:'顺丰速运已揽收，包裹从迈戈仓库发出'}]};
  }
  const previous=o.shipment;
  if(o.status!=='shipped'||!previous||now-Date.parse(previous.updatedAt)<12000)return previous;
  const title=['已到达收件城市分拨中心','快递员正在派送'][previous.events.length-1];
  if(!title)return previous;
  return {...previous,updatedAt:time,events:[...previous.events,{title,time}]};
}
