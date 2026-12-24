import { esc, icon } from './shared.js?v=3.4.0';
import { flashQuote, flashStatus, batchStatus, ticketStatus } from './marketing.js?v=3.4.0';

const e=value=>esc(String(value??''));
const fmt=n=>Number(n||0).toLocaleString('zh-CN');
const date=value=>new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const go=(path,label,cls='')=>`<button data-to="${e(path)}" class="${cls}">${label}</button>`;
const trigger=(action,id,label,cls='')=>`<button class="${cls}" data-cmd="${action}" data-id="${e(id)}">${label}</button>`;
const chevron=icon('chevron-right',15);
const nothing=(title,action='')=>`<div class="empty">${icon('ticket',28)}<h3>${title}</h3>${action}</div>`;
const entry=(route,name,symbol)=>go(route,`<i>${icon(symbol,20)}</i><span>${name}</span>`,'category promo-'+route);
export const promoLinks=()=>entry('flash','限时秒杀','clock')+entry('coupons','领券中心','ticket');

function remaining(value){
  let seconds=Math.max(0,Math.ceil((Date.parse(value)-Date.now())/1000));
  const days=Math.floor(seconds/86400);
  seconds%=86400;
  return (days?days+'天 ':'')+[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
}
const clock=value=>`<time class="deal-time" datetime="${e(value)}">${remaining(value)}</time>`;
export function updateClocks(){
  if(document.hidden)return;
  for(const el of document.querySelectorAll('time.deal-time')){
    const next=remaining(el.dateTime);
    if(el.textContent!==next)el.textContent=next;
  }
}

export const activeDeal=q=>Boolean(q?.active && !q.reason);
export const previewTime=q=>q&&!q.active&&q.reason==='即将开抢'?date(q.start)+' 开抢':'';
export const currentPrice=(s,q)=>activeDeal(q)?q.price:s.price;
export function dealPrice(s,q,range=false){
  const sale=activeDeal(q);
  return `<span class="price${sale?' deal-price':''}"><strong>${fmt(currentPrice(s,q))}</strong><small>免疫豆${range?'起':''}</small>${sale?`<del>${fmt(s.price)}</del>`:''}</span>`;
}
export function dealInfo(q){
  if(!q)return '';
  if(!q.active)return previewTime(q)?`<p class="upcoming">${icon('clock',14)} ${previewTime(q)} · 秒杀价 ${fmt(q.price)} 豆</p>`:'';
  const limits=`每人限 ${q.maxOrders} 次，共 ${q.maxQty} 件`;
  const text=activeDeal(q)?`${limits} · 还能买 ${q.available} 件 · ${q.limit!=null?'活动余 '+fmt(q.remaining)+' 件':'按库存限量'}`:
    `${e(q.reason)}，可按普通价兑换`;
  return `<div class="deal-info"><div class="row"><b>${e(q.name)}</b><small>距结束 ${clock(q.end)}</small></div><p>${text}</p></div>`;
}

function flashGroups(state){
  const index=new Map(state.products.map(p=>[p.id,p]));
  return state.flashes.flatMap(a=>{
    const status=flashStatus(a);
    if(!['进行中','未开始'].includes(status))return [];
    const entries=[];
    for(const item of a.items){
      const p=index.get(item.productId),s=p?.skus.find(row=>row.id===item.skuId);
      if(!s?.onSale||!s.eligible||p.removedAt||s.removedAt||s.stock<s.minQty||s.price<=item.price)continue;
      const q=flashQuote(state,p,s);
      entries.push({p,s,item,q:q?.id===a.id?q:null});
    }
    const live=status==='进行中';
    return entries.length?[{a,entries,live}]:[];
  }).sort((x,y)=>Number(y.live)-Number(x.live)||Date.parse(x.a.start)-Date.parse(y.a.start));
}
function flashRow(row,live,from){
  const {s,p,q,item}=row;
  const action=live?(activeDeal(q)?'去抢购':'查看'):'看商品';
  const label=live&&!activeDeal(q)?e(q?.reason||'已抢完'):`<b>${fmt(item.price)} 豆</b><del>${fmt(s.price)} 豆</del>`;
  return go('product/'+encodeURIComponent(p.id)+'?from='+from+'&sku='+encodeURIComponent(s.id),
    `<img class="thumb" src="${e(s.image||p.image||'/mail/assets/merch.webp')}" alt=""><div class="grow"><h3>${e(p.name)}</h3><p class="sub">${e(s.variant)}</p><div class="deal-offer">${label}</div></div><span class="deal-cta">${action}</span>`,'flash-row');
}
export function homeFlash(state){
  const first=flashGroups(state)[0];
  if(!first)return '';
  const {entries,live,a}=first;
  const featured=entries.find(r=>activeDeal(r.q))||entries[0];
  const time=live?'距结束 '+clock(a.end):date(a.start)+' 开抢';
  return `<section class="flash-home"><div class="row"><h2>限时秒杀</h2><small>${time}</small>${go('flash','全部 '+chevron,'tiny-action')}</div>${flashRow(featured,live,'home')}</section>`;
}
export function flashPage(state){
  return flashGroups(state).map(({a,entries,live})=>{
    const time=live?'距结束 '+clock(a.end):date(a.start)+' 开抢';
    return `<section class="section flash-list">
      <div class="flash-head"><img src="${e(a.cover||entries[0].p.image||'/mail/assets/merch.webp')}" alt=""><div><h2>${e(a.name)}</h2><div class="deal-caption">${live?'抢购中':'即将开始'} · ${time}</div></div></div>
      ${entries.map(row=>flashRow(row,live,'flash')).join('')}</section>`;
  }).join('')||nothing('暂无秒杀活动',go('home','去逛商城','soft'));
}

const face=b=>b.kind==='fixed'?fmt(b.amount)+' 豆':b.rate+' 折';
const condition=b=>(b.threshold?'满 '+fmt(b.threshold)+' 豆可用':'无门槛')+(b.kind==='percent'?' · 最高减 '+fmt(b.cap)+' 豆':'');
const value=b=>b.kind==='fixed'?'减 '+face(b):face(b);
function batches(state){
  return state.batches.map(b=>{
    const issued=state.tickets.filter(t=>!t.isSample&&t.batchId===b.id);
    const status=batchStatus(b,issued.length,Date.now());
    const mine=issued.filter(t=>t.uid===state.uid).length;
    return {b,status,mine,canClaim:status==='领取中'&&mine<b.perUser};
  }).filter(row=>!['草稿','已结束','停止领取'].includes(row.status))
    .sort((x,y)=>Number(y.canClaim)-Number(x.canClaim));
}
function mine(state){
  return [...state.tickets,...state.ticketExamples].filter(t=>t.isSample||t.uid===state.uid)
    .flatMap(t=>{
      const b=t.batch||state.batches.find(b=>b.id===t.batchId);
      return b?[{t,b,status:ticketStatus(t,b,Date.now())}]:[];
    });
}
export const ticketCount=state=>mine(state).filter(row=>!row.t.isSample&&row.status==='可使用').length;
export function productCoupon(state){
  const available=batches(state).filter(row=>row.canClaim);
  if(!available.length)return '';
  return go('coupons?from='+encodeURIComponent(location.hash.slice(1)),`${icon('ticket',17)}<b>领券</b><span>${available.slice(0,2).map(({b})=>value(b)).join('　')}</span>${chevron}`,'product-coupon');
}

function ticketCard(b,action,detail,extra='',muted=false){
  return `<article class="voucher${muted?' inactive':''}">
    <div class="voucher-summary"><div class="voucher-value"><strong>${face(b)}</strong><small>${b.kind==='fixed'?'满减券':'折扣券'}</small></div>
    <div class="grow"><h3>${e(b.name)}</h3><p>${condition(b)}</p></div>${action}</div>
    <div class="voucher-info">${detail}<p>使用期 ${date(b.useStart)} 至 ${date(b.useEnd)}</p>${extra}</div></article>`;
}
export function couponCenter(state){
  const rows=batches(state);
  const link=go('my-coupons?from=coupons','我的优惠券 '+chevron,'tiny-action');
  const cards=rows.map(({b,mine,status,canClaim})=>{
    const label=mine>=b.perUser?(b.perUser===1?'已领取':'已达限领数'):status;
    const action=canClaim?trigger('claim',b.id,'领取','soft'):`<small>${label}</small>`;
    return ticketCard(b,action,`<p>全平台通用 · 每人限领 ${fmt(b.perUser)} 张${mine?' · 已领 '+fmt(mine)+' 张':''}</p>`,
      `<p>领取期 ${date(b.claimStart)} 至 ${date(b.claimEnd)}</p>`,!canClaim);
  }).join('');
  return `<div class="pad"><div class="row"><span class="sub">秒杀订单不可用券</span>${link}</div>
    ${cards||nothing('暂无可领取的优惠券')}</div>`;
}

export function couponBook(state,selected){
  const tabs=['可使用','待生效','已使用','已过期'];
  const controls=tabs.map(k=>`<button data-cmd="ticket-tab" data-id="${k}" class="${selected===k?'on':''}" aria-pressed="${selected===k}">${k}</button>`).join('');
  const cards=mine(state).filter(row=>row.status===selected||(selected==='可使用'&&row.status==='使用中')).map(({b,t,status})=>{
    const used=status==='已使用',valid=status==='可使用',more=t.orderId&&['已使用','使用中'].includes(status);
    const action=more?go('order/'+t.orderId+'?from=my-coupons','订单'+chevron,'tiny-action'):valid&&!t.isSample?go('home','去使用','soft'):'';
    const record=status==='使用中'?'<p><b>使用中</b> · 正在确认订单</p>':used?`<p>${date(t.usedAt)} 使用 · 已省 ${fmt(t.discount)} 豆</p>`:'';
    const detail=`<p>${t.isSample?'<span class="example-label">只读示例</span> ':''}券号 ${e(t.id)}</p>`;
    const order=more?`<p>订单 ${e(t.orderId)}</p>`:'';
    return ticketCard(b,action,detail,record+order,used||status==='已过期');
  }).join('');
  return `<div class="tabs voucher-tabs">${controls}</div><div class="pad">
    <div class="row"><span class="sub">全平台通用 · 秒杀订单不可用</span>${go('coupons?from=my-coupons','领券中心 '+chevron,'tiny-action')}</div>
    ${cards||nothing('暂无'+selected+'的优惠券',selected==='可使用'?go('coupons?from=my-coupons','去领券','soft'):'')}</div>`;
}

export function couponChooser(quote,choice,stale){
  if(quote.flashDiscount)return '<p class="notice">秒杀订单不可使用优惠券</p>';
  if(!quote.options?.length)return '<div class="kv"><span>优惠券</span><span class="minor">暂无可用券</span></div>';
  const selected=quote.couponId;
  const caption=selected?quote.couponName+' · 省 '+fmt(quote.couponDiscount)+' 豆':choice===''?'不使用优惠券':'暂无可用券';
  const row=(id,title,description,disabled=false)=>`<button type="button" class="coupon-option" data-cmd="choose-coupon" data-id="${e(id)}" aria-pressed="${(selected||'')===id}" ${disabled||stale?'disabled':''}><span>${e(title)}<small>${e(description)}</small></span>${(selected||'')===id?icon('circle-check',20):icon('circle',17)}</button>`;
  return `<details class="coupon-chooser"><summary>${icon('ticket',15)}优惠券<span>${e(caption)}</span>${icon('chevron-down',15)}</summary>
    ${quote.options.map(({ticket,batch,discount,reason})=>row(ticket.id,batch.name+' · '+value(batch),condition(batch)+' · '+date(batch.useEnd)+' 到期 · '+(reason||'省 '+fmt(discount)+' 豆'),!!reason)).join('')}
    ${row('','不使用优惠券','保留优惠券，稍后使用')}</details>`;
}
