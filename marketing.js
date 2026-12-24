import { activeAfter } from './fulfillment.js?v=3.4.0';

export function flashStatus(a,now=Date.now()){
  if(!a.published)return '草稿';
  if(a.endedAt||now>=Date.parse(a.end))return '已结束';
  return now<Date.parse(a.start)?'未开始':'进行中';
}
export function batchStatus(b,issuedCount,now=Date.now()){
  if(!b.published)return '草稿';
  if(now>=Date.parse(b.claimEnd))return '已结束';
  if(b.stoppedAt)return '停止领取';
  if(now<Date.parse(b.claimStart))return '待领取';
  return issuedCount>=b.quantity?'已领完':'领取中';
}
export function ticketStatus(t,b,now=Date.now()){
  if(t.status==='used')return '已使用';
  if(t.status==='locked')return '使用中';
  if(now>=Date.parse(b.useEnd))return '已过期';
  return now<Date.parse(b.useStart)?'待生效':'可使用';
}

export function flashQuote(s,p,sk,now=Date.now()){
  if(!sk||p?.removedAt||sk.removedAt)return null;
  let next;
  for(const a of s.flashes){
    const stage=flashStatus(a,now);
    if(stage!=='进行中'&&stage!=='未开始')continue;
    const item=a.items.find(i=>i.skuId===sk.id&&i.productId===p.id);
    if(!item)continue;
    const {maxOrders,maxQty,limit,price}=item;
    // All holds and successful purchases consume capacity. Refunds never restore it.
    let used=0,orders=0,qty=0;
    for(const row of s.participations){
      if(row.flashId!==a.id||row.productId!==p.id||row.status==='released')continue;
      used+=row.items.find(i=>i.skuId===sk.id)?.qty||0;
      if(row.uid===s.uid){orders++;qty+=row.qty;}
    }
    const remaining=limit==null?null:Math.max(0,limit-used);
    const allowance=orders>=maxOrders?0:Math.max(0,maxQty-qty);
    const active=stage==='进行中';
    const reason=!sk.onSale||!sk.eligible||sk.stock<sk.minQty?'商品暂不可兑':
      sk.price<=price?'普通价已低于或等于秒杀价':!active?'即将开抢':
      allowance<sk.minQty?'本场限购额度已用完':
      remaining!=null&&remaining<sk.minQty?'本规格秒杀名额已抢完':'';
    const offer={id:a.id,name:a.name,start:a.start,end:a.end,price,maxOrders,maxQty,limit,remaining,
      available:reason?0:Math.min(sk.stock,allowance,remaining??Infinity),allowance,reason,active};
    if(active)return offer;
    if(!next||a.start<next.start)next=offer;
  }
  return next||null;
}

function couponOptions(s,subtotal,flash,now){
  return s.tickets.filter(t=>t.uid===s.uid&&t.status!=='used').map(ticket=>{
    const batch=s.batches.find(b=>b.id===ticket.batchId);
    const stage=ticketStatus(ticket,batch,now);
    const discount=Math.min(subtotal-1,batch.kind==='fixed'?batch.amount:
      Math.floor(subtotal*(100-Math.round(batch.rate*10))/100),batch.kind==='percent'?batch.cap:Infinity);
    const reason=stage!=='可使用'?stage:flash?'秒杀订单不可使用优惠券':
      subtotal<batch.threshold?'还差 '+(batch.threshold-subtotal)+' 豆可用':discount<=0?'优惠后至少实付 1 豆':'';
    return {ticket,batch,reason,discount:reason?0:discount};
  }).filter(option=>option.reason!=='已过期')
    .sort((a,b)=>b.discount-a.discount||Date.parse(a.batch.useEnd)-Date.parse(b.batch.useEnd)||a.ticket.id.localeCompare(b.ticket.id));
}

// Largest remainders give a deterministic integer allocation even for very large orders.
function allocate(items,total,discount){
  const ratios=items.map(line=>BigInt(line.price*line.qty)*BigInt(discount));
  const divisor=BigInt(total);
  let remainder=discount;
  const parts=ratios.map((r,i)=>{
    const share=Number(r/divisor);
    items[i].couponDiscount=share;
    remainder-=share;
    return {i,fraction:Number(r%divisor)};
  });
  parts.sort((a,b)=>b.fraction-a.fraction||a.i-b.i);
  for(const {i} of parts.slice(0,remainder))items[i].couponDiscount++;
  for(const line of items)line.paid=line.price*line.qty-line.couponDiscount;
}

export function checkoutQuote(s,requested,choice='auto',now=Date.now()){
  const items=[],bySku=new Map(),usage=new Map();
  let error='';
  for(const input of requested){
    const p=s.products.find(p=>p.id===input.productId);
    const sk=p?.skus.find(k=>k.id===input.skuId);
    if(!p||!sk||!sk.onSale||!sk.eligible||sk.removedAt||p.removedAt){error='商品或规格已下架，请重新选择';continue;}
    if(!Number.isInteger(input.qty)||input.qty<sk.minQty||input.qty>999){error='请确认商品数量及起订量';continue;}
    let row=bySku.get(sk.id);
    if(!row){
      row={productId:p.id,skuId:sk.id,qty:0,price:sk.price,originalPrice:sk.price,flashId:'',flashName:'',flashDiscount:0};
      items.push(row);bySku.set(sk.id,row);
    }
    row.qty+=input.qty;
    if(row.qty>sk.stock)error='可用库存不足，请减少数量';
    const deal=flashQuote(s,p,sk,now);
    if(!deal||deal.reason)continue;
    const group=deal.id+'|'+p.id;
    const count=(usage.get(group)||0)+input.qty;
    usage.set(group,count);
    if(count>deal.allowance)error='同款商品本场还可秒杀 '+deal.allowance+' 件，请减少数量';
    else if(row.qty>deal.available)error='该规格还可秒杀 '+deal.available+' 件，请减少数量';
    Object.assign(row,{price:deal.price,flashId:deal.id,flashName:deal.name,flashDiscount:(sk.price-deal.price)*row.qty});
  }
  const originalTotal=items.reduce((sum,r)=>sum+r.originalPrice*r.qty,0);
  const flashDiscount=items.reduce((sum,r)=>sum+r.flashDiscount,0);
  const subtotal=originalTotal-flashDiscount;
  const options=couponOptions(s,subtotal,flashDiscount>0,now);
  const option=options.find(x=>!x.reason&&(choice==='auto'||x.ticket.id===choice));
  if(choice&&choice!=='auto'&&!option)error=options.find(x=>x.ticket.id===choice)?.reason||'优惠券已不可用，请重新选择';
  const couponDiscount=option?.discount||0,couponId=option?.ticket.id||'';
  if(subtotal)allocate(items,subtotal,couponDiscount);
  else error||='请选择商品';
  const key=JSON.stringify([items.map(i=>[i.productId,i.skuId,i.qty,i.originalPrice,i.price,i.flashId,i.couponDiscount]),couponId]);
  return {error,originalTotal,flashDiscount,couponDiscount,total:subtotal-couponDiscount,couponId,
    couponName:option?.batch.name||'',couponBatchId:option?.batch.id||'',options,items,key};
}

// Unit positions stay reserved while a return is pending, even across out-of-order settlements.
export function refundPart(s,o,line,qty){
  const indices=[];
  const occupied=new Set();
  for(const a of s.aftersales){
    if(a.orderId!==o.id||(!activeAfter(a)&&a.status!=='refunded'))continue;
    for(const part of a.items||[a]){
      if(part.skuId!==line.skuId)continue;
      for(const n of part.units||[])occupied.add(n);
    }
  }
  const paid=line.paid??line.price*line.qty;
  let amount=0;
  for(let n=0;n<line.qty&&indices.length<qty;n++){
    if(occupied.has(n))continue;
    indices.push(n);
    amount+=Math.floor(paid/line.qty)+(n<paid%line.qty?1:0);
  }
  return {units:indices,amount};
}
export const refundEstimate=(s,o,line,qty)=>refundPart(s,o,line,qty).amount;
