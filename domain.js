const randomUUID = () => globalThis.crypto.randomUUID();
import { channelOfferPool, orderExamples } from './seed.js?v=4.0.0';
import { initEdition } from './edition-seed.js?v=4.0.0';
import { ticketExamples } from './marketing-seed.js?v=4.0.0';
import { checkoutQuote, refundPart } from './marketing.js?v=4.0.0';
import { marketingAction, reserveBenefits, settleBenefits } from './marketing-actions.js?v=4.0.0';
import { recordOperation, sampleAuditLog } from './audit.js?v=4.0.0';
import { nextChannelEvent, activeAfter, canCloseOnReceipt, receiptDueAt } from './fulfillment.js?v=4.0.0';
import {provider,providerName} from './providers.js?v=4.0.0';
import { instantiateSpu, offerView, skuQuote, updateSummaries, upgradeCatalog, productCodes } from './catalog.js?v=4.0.0';
import { templates, categoryByKey, assignLabels, references } from './dictionary.js?v=4.0.0';

const text = (s, max = 160) => typeof s === 'string' ? s.trim().slice(0, max) : '';
const time = () => new Date().toISOString();
const id = prefix => prefix + new Date().toISOString().slice(0, 10).replaceAll('-', '') + randomUUID().replaceAll('-', '').slice(0, 9).toUpperCase();
export class ActionError extends Error {}
function check(ok, message) { if (!ok) throw new ActionError(message); }
function integer(n, min, max, label) {
  check(Number.isSafeInteger(n) && n >= min && n <= max, label);
  return n;
}
function lookup(rows, key, label) {
  const row = rows.find(r => r.id === key);
  check(row, label);
  return row;
}
const product = (s, key) => lookup(s.products, key, '未找到商品');
const order = (s, key) => lookup(s.orders, key, '未找到兑换订单');
const after = (s, key) => lookup(s.aftersales, key, '未找到售后申请');
const sameLine = (a,b) => a.skuId && b.skuId ? a.skuId===b.skuId : a.productId===b.productId && a.variant===b.variant;
const activeRequests = (s, o) => s.aftersales.filter(r => r.orderId === o.id && activeAfter(r));
function note(row, title) {
  row.updatedAt = time();
  row.timeline.push({title, time:row.updatedAt});
}
function postLedger(s, o, delta, title,kind='debit') {
  check(s.balance + delta >= 0, '可用免疫豆不足，还差 ' + (-(s.balance + delta)) + ' 豆');
  s.balance += delta;
  s.ledger.unshift({id:id('LS'),uid:o.uid,orderId:o.id,kind,amount:kind==='debit'?-o.total:delta,
    flashIds:o.flashIds||[],couponId:o.couponId||'',originalTotal:o.originalTotal??o.total,
    flashDiscount:o.flashDiscount||0,couponDiscount:o.couponDiscount||0,paidTotal:o.payment==='paid'||kind==='debit'?o.total:0,
    delta,balance:s.balance,held:s.held,title,createdAt:time()});
}
export function migrateState(input){
  const s=upgradeCatalog(input,channelOfferPool);
  return s.edition?s:initEdition(structuredClone(s),'v3',channelOfferPool);
}
export function publicState(input) {
  const s=migrateState(input);
  const { requests,channelChanges,stockPools,...view } = s;
  const sampleLogs=sampleAuditLog(s.demoStartedAt).filter(log=>s.edition!=='v1'||!/迈戈|渠道|MG-|查原单/.test(log.action+log.target+log.actor));
  return {...view,ticketExamples:s.edition==='v3'?ticketExamples(s):[],orderExamples:orderExamples(s),
    auditLog:[...s.auditLog,...sampleLogs],channelOffers:s.edition==='v1'?[]:offerView(s,channelOfferPool)};
}
function findSku(p,item) {
  const sk=item.skuId?p.skus.find(sk=>sk.id===item.skuId):p.skus.find(sk=>sk.variant===(item.variant||p.variants[0]));
  check(sk,'该商品规格已失效，请重新选择');
  return sk;
}
function changeStock(s,sk,delta) {
  if(sk.poolId) s.stockPools[sk.poolId]+=delta;
  else sk.stock+=delta;
}
function changeCart(s, a) {
  if(a.qty===0 && a.skuId){
    s.cart=s.cart.filter(row=>row.skuId!==a.skuId || row.productId!==a.productId);
    return {productId:a.productId,qty:0};
  }
  const p = product(s, a.productId);
  const sk=findSku(p,a),variant=sk.variant;
  const qty = integer(a.qty, 0, 999, '购物车数量应为 0 到 999 的整数');
  if (qty > 0) check(sk.onSale && sk.eligible && sk.stock >= qty && qty >= sk.minQty, '商品已下架、库存不足或未达到起订量');
  const prev = s.cart.find(row => row.skuId===sk.id);
  if (qty === 0) s.cart = s.cart.filter(row => row !== prev);
  else if (prev) prev.qty = qty;
  else s.cart.push({productId:p.id,variant,qty,skuId:sk.id,price:sk.price,quoteKey:sk.quoteKey});
  return {productId:p.id,qty};
}
function saveAddress(s, a) {
  const input = a.address || {};
  const already = input.id ? lookup(s.addresses,input.id,'地址不存在') : null;
  const address = {id:already?.id ?? id('AD'),name:text(input.name,32),phone:text(input.phone,20),
    region:text(input.region,100),detail:text(input.detail,180),isDefault:input.isDefault === true};
  check(address.name && address.region && address.detail && /^1\d{10}$/.test(address.phone), '请填写完整收货信息和 11 位手机号');
  if (s.addresses.length === 0 || already?.isDefault) address.isDefault = true;
  if (address.isDefault) s.addresses.forEach(row => { row.isDefault = false; });
  if (already) Object.assign(already,address);
  else s.addresses.push(address);
  return {id:address.id};
}
function createOrder(s, a) {
  check(s.identity==='verified','请先登录并完成业务认证');
  check(Array.isArray(a.items) && a.items.length > 0 && a.items.length <= 50, '一次兑换须选择 1 到 50 项商品');
  const requestedStock = new Map();
  const items = [];
  let kind,subtype,fulfillment;
  for (const item of a.items) {
    const p = product(s,item.productId);
    const sk=findSku(p,item),variant=sk.variant;
    check(sk.onSale && sk.eligible, '商品或规格已失效：'+(sk.reasons.join('、')||'已下架'));
    const qty = integer(item.qty,1,999,'请确认兑换数量');
    check(qty>=sk.minQty,'未达到规格起订量');
    check(item.price===sk.price && item.quoteKey===sk.quoteKey,'商品规格或报价已变动，请重新确认');
    const route=p.providerId;
    if(route!=='platform')check(s.providers.some(r=>r.id===route&&r.enabled)&&provider(route)?.matches(channelOfferPool,p,sk),
      '商品规格已变化，请重新选择');
    check(!fulfillment||fulfillment===route,'不同包裹请分开结算');
    fulfillment=route;
    check(!subtype || subtype===p.subtype, '不同交付方式的商品请分开结算');
    kind = p.kind;subtype=p.subtype;
    const stockId=sk.poolId||sk.id;
    const used = (requestedStock.get(stockId) || 0) + qty;
    check(sk.stock >= used, '库存不足：' + p.name);
    requestedStock.set(stockId,used);
    const line = items.find(row => row.skuId===sk.id);
    if (line) line.qty += qty;
    else items.push({productId:p.id,skuId:sk.id,name:p.name,image:sk.image,variant,qty,price:sk.price,refundedQty:0,
      productSource:p.productSource,providerId:route,...productCodes(p,sk),channelPrice:route==='platform'?null:sk.basePrice,
      subtype:p.subtype,rulesText:p.rulesText,basePrice:sk.pricingBase,salePrice:sk.salePrice,rule:{...sk.effectiveRule},
      ratio:s.settings.ratio,quoteKey:sk.quoteKey});
  }
  const address = kind === 'physical' ? lookup(s.addresses,a.addressId,'请选择收货地址') : null;
  if (address) check(!/(新疆|西藏|香港|澳门|台湾)/.test(address.region), '该地区暂不支持包邮兑换，请更换收货地址');
  const account = kind === 'recharge' ? text(a.account,32) : '';
  if (kind === 'recharge') check(/^1\d{10}$/.test(account), '请输入正确的 11 位充值手机号');
  const quote=checkoutQuote(s,items,a.couponId||'');
  check(!quote.error,quote.error);
  check(a.promotionKey===quote.key||(!a.promotionKey&&!quote.couponId&&!quote.flashDiscount),
    '活动或优惠有变化，请重新确认订单金额');
  const {total,originalTotal,flashDiscount,couponDiscount,couponId,couponName,couponBatchId}=quote;
  const flashIds=[...new Set(quote.items.map(row=>row.flashId).filter(Boolean))];
  for(const [i,line] of items.entries())Object.assign(line,quote.items[i]);
  check(s.balance >= total, '可用免疫豆不足，还差 ' + (total-s.balance) + ' 豆');
  const createdAt = time();
  const key = id('EX');
  const o = {id:key,channelId:null,fulfillment,source:'native',uid:s.uid,kind,subtype:items[0].subtype,
    status:'confirming',stockStatus:'held',originalTotal,flashIds,flashDiscount,couponDiscount,couponId,couponName,couponBatchId,
    items,total,refunded:0,createdAt,updatedAt:createdAt,address:address ? {...address} : null,account,
    shipment:null,delivery:null,timeline:[{title:'专家说商城已生成订单',time:createdAt}]};
  s.orders.unshift(o);
  reserveBenefits(s,o);
  if(couponId||flashIds.length)note(o,couponId?'优惠券已锁定':'秒杀资格及名额已锁定');
  for(const line of items)changeStock(s,findSku(product(s,line.productId),line),-line.qty);
  note(o,'库存已暂扣，等待兑换确认');
  if(fulfillment==='platform'){
    const mode=s.platformMode;
    s.platformMode='success';
    o.payment='checking';
    if(mode==='timeout'){
      // Exclude an unresolved debit from spendable beans across both storefronts.
      s.balance-=total;
      o.awaitingDebit=true;
      note(o,'扣豆结果待核对，请勿重复兑换');
    }else settleDirect(s,o,mode);
  }else{
    const mode=s.channelMode;
    s.channelMode='success';
    s.held+=total;
    o.payment='held';
    postLedger(s,o,-total,'兑换暂扣 · '+items[0].name,'hold');
    note(o,'已暂扣 '+total+' 豆，已向'+providerName(fulfillment)+'提交订单（模拟）');
    if(mode==='timeout')note(o,'渠道响应超时，正在核对原单');
    else settleChannel(s,o,mode);
  }
  if(a.fromCart&&o.status!=='failed'){
    for(const line of items){
      const row=s.cart.find(c=>sameLine(c,line));
      if(row)row.qty-=line.qty;
    }
    s.cart=s.cart.filter(row=>row.qty>0);
  }
  return {id:key};
}
function settleDirect(s,o,outcome){
  check(['success','failed','unknown'].includes(outcome),'未知扣豆结果');
  if(o.payment!=='checking'){
    check(o.payment==='paid'&&outcome==='success'||o.payment==='released'&&outcome==='failed','原单结果已确定');
    return {id:o.id,changed:false};
  }
  if(outcome==='unknown'){
    note(o,'原单仍在核对，保留库存');
    return {id:o.id};
  }
  if(o.awaitingDebit){
    s.balance+=o.total;
    delete o.awaitingDebit;
  }
  if(outcome==='success'){
    postLedger(s,o,-o.total,'商品兑换 · '+o.items[0].name);
    completeOrder(s,o);
    note(o,'平台自营仓待发货');
  }else{
    o.status='failed';
    o.stockStatus=o.payment='released';
    for(const line of o.items)changeStock(s,findSku(product(s,line.productId),line),line.qty);
    settleBenefits(s,o,false);
    note(o,'扣豆未成功，库存已释放');
  }
  return {id:o.id};
}
function completeOrder(s,o){
  const {kind,items}=o;
  check(o.stockStatus==='held','库存占用与订单状态不一致');
  o.stockStatus='deducted';
  settleBenefits(s,o,true);
  o.payment='paid';
  o.status=kind==='physical'?'pending_ship':kind==='card'?'completed':'processing';
  for(const line of items)product(s,line.productId).redeemed+=line.qty;
  note(o,'兑换成功，库存和免疫豆已实扣');
  if (kind === 'card') {
    const expiresAt=new Date(Date.now()+90*86400000).toISOString();
    const entitlements=items.flatMap(row=>Array.from({length:row.qty},()=>({
      skuId:row.skuId,name:row.name,variant:row.variant,subtype:row.subtype,rulesText:row.rulesText,code:id('DEMO-'),expiresAt
    })));
    const codes=entitlements.map(e=>e.code);
    o.delivery = {code:codes[0],codes,entitlements,expiresAt};
    note(o,'模拟卡券已发放');
  }
  if (kind === 'recharge') note(o,'已提交充值，等待到账');
}
function releaseOrder(s,o,cancelled){
  check(o.status==='confirming'&&o.payment==='held'&&o.stockStatus==='held'&&s.held>=o.total,
    '订单已处理，无法释放暂扣');
  s.held-=o.total;
  o.status=cancelled?'cancelled':'failed';
  o.stockStatus=o.payment='released';
  settleBenefits(s,o,false);
  if(o.couponId||o.flashIds?.length)note(o,o.couponId?'优惠券已解锁':'秒杀资格及名额已释放');
  for(const line of o.items){
    const sk=findSku(product(s,line.productId),line);
    const unavailable=Math.min(sk.stockShortfall||0,line.qty);
    sk.stockShortfall=(sk.stockShortfall||0)-unavailable;
    changeStock(s,sk,line.qty-unavailable);
  }
  postLedger(s,o,o.total,cancelled?'取消兑换，释放暂扣':'下单失败，释放暂扣','release');
  note(o,(cancelled?'订单已取消':'兑换失败')+'，已释放暂扣的免疫豆和库存');
  return {id:o.id};
}
function cancelOrder(s,o){
  check(o.fulfillment!=='platform','请等待扣豆结果核实');
  if(o.status==='cancelled')return {id:o.id,changed:false};
  check(o.status==='confirming'&&!o.channelId,'兑换已确认，无法取消，请查看订单或申请售后');
  // This demo simulates the original order cancellation acknowledgement in the same transaction.
  note(o,'用户申请取消兑换');
  note(o,providerName(o.fulfillment)+'已确认撤销（模拟）');
  return releaseOrder(s,o,true);
}
function settleChannel(s,o,outcome){
  const adapter=provider(o.fulfillment);
  check(adapter&&['success','failed','unknown'].includes(outcome),'请核对订单和查单结果');
  if(o.payment!=='held'){
    check((o.payment==='paid'&&outcome==='success')||(o.payment==='released'&&outcome==='failed'),'订单已处理，不能更改结果');
    return {id:o.id};
  }
  if(outcome==='unknown'){
    note(o,'查原单仍未确认，继续保留暂扣');
    return {id:o.id};
  }
  check(s.held>=o.total,'暂扣记录不一致，请核对订单');
  if(outcome==='failed')return releaseOrder(s,o,false);
  s.held-=o.total;
  o.channelId=adapter.submit(o);
  note(o,adapter.info.name+'已接单（模拟）');
  // Both available balances were reduced when the order was reserved.
  postLedger(s,o,0,'暂扣转实扣 · '+o.total+' 豆');
  completeOrder(s,o);
  return {id:o.id};
}
function shipping(s,a) {
  const o = order(s,a.orderId);
  check(o.fulfillment==='platform','渠道订单只能同步物流');
  const carrier = text(a.carrier,40);
  const tracking = text(a.tracking,60);
  check(o.kind === 'physical', '此订单没有实物物流');
  if (o.shipment?.carrier === carrier && o.shipment?.tracking === tracking) return {id:o.id};
  check(o.status === 'pending_ship' && !activeRequests(s,o).length,'订单当前不可发货，请检查售后状态');
  check(carrier && tracking,'请填写承运商与物流单号');
  const updatedAt=time();
  o.shipment = {carrier,tracking,shippedAt:updatedAt,updatedAt,events:[{time:updatedAt,title:'平台已登记发货 · '+carrier}]};
  o.status = 'shipped';
  note(o,'平台已发货 · '+carrier);
  return {id:o.id};
}
function receiveOrder(s,a){
  const o=order(s,a.orderId);
  const automatic=a.type==='order.autoReceive';
  if(o.status==='completed'&&o.kind==='physical')return {id:o.id,changed:false};
  check(o.status==='shipped'&&o.kind==='physical'&&o.shipment,'订单当前不可确认收货');
  const pending=activeRequests(s,o);
  if(automatic){
    const due=receiptDueAt(o);
    if(!due||Date.parse(due)>Date.now()||pending.length)return {id:o.id,changed:false};
  }else{
    check(pending.every(canCloseOnReceipt),'退件或退款正在处理中，暂不能确认收货');
    if(a.afterIds!==undefined)check(Array.isArray(a.afterIds)&&a.afterIds.length===pending.length&&
      pending.every(r=>a.afterIds.includes(r.id)),'售后进度有变化，请重新确认');
    for(const r of pending){
      if(r.channelAfterId)note(r,providerName(o.fulfillment)+'已确认撤销（模拟）');
      r.status='closed';
      r.closeReason='用户确认收货，未寄回的售后申请已自动关闭';
      note(r,r.closeReason);
      r.closedAt=r.updatedAt;
      note(o,'确认收货，关闭售后申请 '+r.id);
    }
  }
  o.status='completed';
  o.receiptMethod=automatic?'automatic':'manual';
  note(o,automatic?'发货已满 7 天，系统自动确认收货':'用户已确认收货');
  o.receivedAt=o.updatedAt;
  o.shipment.updatedAt=o.updatedAt;
  o.shipment.events.push({time:o.updatedAt,title:automatic?'系统自动确认收货':'用户确认签收'});
  return {id:o.id,closedAfterIds:pending.map(r=>r.id)};
}
function refreshChannel(s,a){
  const o=order(s,a.orderId);
  const adapter=provider(o.fulfillment);
  check(adapter&&o.channelId&&o.kind==='physical','该订单没有渠道物流');
  if(activeRequests(s,o).length&&o.status==='pending_ship')return {id:o.id,changed:false};
  const shipment=adapter.tracking(o,Date.now());
  if(shipment===o.shipment)return {id:o.id,changed:false};
  o.shipment=shipment;
  o.status='shipped';
  note(o,adapter.info.name+'物流 · '+shipment.events.at(-1).title);
  return {id:o.id,changed:true};
}
function openAfter(s,o,fields) {
  const createdAt = time();
  const r = {id:id('AS'),uid:o.uid,orderId:o.id,status:'requested',createdAt,updatedAt:createdAt,
    requiresReturn:false,carrier:'',tracking:'',note:'',timeline:[{title:'已提交售后申请',time:createdAt}],...fields};
  s.aftersales.unshift(r);
  const adapter=provider(o.fulfillment);
  if(adapter){
    r.channelAfterId=adapter.afterId(r);
    note(r,adapter.info.name+'已受理申请（模拟）');
  }
  note(o,'售后申请已提交');
  return r;
}
function createAfter(s,a) {
  const o = order(s,a.orderId);
  check(o.kind === 'physical', '虚拟商品按实际交付结果处理，已发放卡券不支持自主退货');
  check(['pending_ship','shipped','completed'].includes(o.status), '当前订单不能申请售后');
  const reason = text(a.reason,360);
  check(reason,'请选择或填写售后原因');
  const pending = activeRequests(s,o);
  const whole = o.status === 'pending_ship';
  const line = o.items.find(r => sameLine(r,a));
  check(line,'请指定原单商品和规格');
  if (whole) check(!pending.length, '该订单已有进行中的售后');
  const candidates = whole ? o.items : [line];
  const items = candidates.map(row => {
    const reserved = pending.flatMap(r => r.items).filter(part => sameLine(part,row)).reduce((n,part)=>n+part.qty,0);
    const remaining = row.qty-row.refundedQty-reserved;
    const qty = whole ? remaining : integer(a.qty,1,row.qty,'请确认申请数量');
    check(qty > 0 && qty <= remaining,'可退数量不足或已有同商品申请');
    return {productId:row.productId,skuId:row.skuId,variant:row.variant,qty,...refundPart(s,o,row,qty)};
  });
  const amount = items.reduce((n,part)=>n+part.amount,0);
  const r = openAfter(s,o,{productId:line.productId,skuId:line.skuId,variant:line.variant,qty:items.reduce((n,x)=>n+x.qty,0),
    items,amount,reason,requiresReturn:!whole});
  return {id:r.id};
}
function settleRefund(s,o,r) {
  check((r.amount>0||r.amount===0&&o.kind==='physical'&&r.items.every(p=>p.amount===0))&&
    o.refunded+r.amount<=o.total,'退豆金额超过原单剩余实扣');
  for (const part of r.items) {
    const line = o.items.find(row => sameLine(row,part));
    check(line && part.qty <= line.qty-line.refundedQty,'退货数量超过原单可退数');
    line.refundedQty += part.qty;
    const amount=part.amount??part.qty*line.price;
    line.refundedAmount=(line.refundedAmount||0)+amount;
    check(line.refundedAmount<=(line.paid??line.price*line.qty),'退豆金额超过原商品实扣');
    if (o.kind === 'physical') {
      const p = product(s,part.productId);
      const sk=p.skus.find(k=>sameLine({skuId:k.id,variant:k.variant,productId:p.id},line));
      if(sk&&o.fulfillment==='platform')changeStock(s,sk,part.qty);
      p.redeemed = Math.max(0,p.redeemed-part.qty);
    }
  }
  if(r.amount){
    postLedger(s,o,r.amount,'售后退豆 · ' + (o.items.find(l=>l.productId===r.productId)?.name || o.items[0].name),'refund');
    s.ledger[0].afterId = r.id;
  }
  o.refunded += r.amount;
  if(o.refunded===o.total&&o.items.every(i=>i.refundedQty===i.qty))o.status='refunded';
  r.status = 'refunded';
  note(r,r.amount?'免疫豆已到账':'退货完成，该商品实付为 0 豆');
  note(o,r.amount?'售后退豆到账 · ' + r.amount + ' 豆':'退货完成，无需退豆');
}
function handleAfter(s,a) {
  const r = after(s,a.afterId);
  const o = order(s,r.orderId);
  const name=providerName(o.fulfillment);
  check(r.status!=='closed','确认收货后本次售后已关闭');
  if(!['after.return','after.cancel'].includes(a.type)){
    const callback=a.type.startsWith('after.channel');
    check(callback===!!provider(o.fulfillment),'请按订单履约方处理售后');
    if(callback)check(r.channelAfterId&&a.channelAfterId===r.channelAfterId,name+'售后编号不匹配');
  }
  if(a.type==='after.note'){
    const value=text(a.note,360);
    check(value,'请填写处理备注');
    if(r.note!==value){r.note=value;note(r,'平台已更新处理备注');}
    return {id:r.id};
  }
  const transitions = {
    'after.approve':[['requested'],r.requiresReturn ? 'awaiting_return' : 'approved','售后审核已通过'],
    'after.channelApprove':[['requested'],r.requiresReturn ? 'awaiting_return' : 'approved',name+'审核已通过（模拟回传）'],
    'after.channelReject':[['requested'],'rejected',name+'已驳回申请（模拟回传）'],
    'after.reject':[['requested'],'rejected','售后申请已驳回'],
    'after.cancel':[['requested','awaiting_return'],'cancelled','用户已撤销售后'],
    'after.return':[['awaiting_return'],'returned','已填写寄回物流'],
    'after.refund':[['returned','approved'],'refunded','免疫豆已到账'],
    'after.channelRefund':[['returned','approved'],'refunded','免疫豆已到账'],
  };
  const [available,target,title] = transitions[a.type];
  if(a.type==='after.channelRefund'){
    const ref=text(a.refundId,81);
    check(ref&&ref.length<=80,'请填写渠道退款编号，最多 80 个字符');
    const amount=integer(a.amount,0,Number.MAX_SAFE_INTEGER,'请填写本次渠道退款对应的免疫豆数');
    check(!s.aftersales.some(row=>row.id!==r.id&&(row.refundId===ref||row.pendingRefundId===ref)),
      '该渠道退款编号已关联其他售后单');
    if(r.status==='refunded'){
      check(ref===r.refundId&&amount===r.amount,'售后已退豆，回执与原记录不一致');
      return {id:r.id};
    }
    check(available.includes(r.status),'当前售后进度尚不能退豆');
    if(amount!==r.amount){
      r.pendingRefundId=ref;
      r.refundIssue='回传 '+amount+' 豆，原单应退 '+r.amount+' 豆，待核对';
      note(r,'退款信息待核对，尚未退豆');
      return {id:r.id,refundIssue:r.refundIssue};
    }
    r.refundId=ref;
    delete r.pendingRefundId;
    delete r.refundIssue;
  }
  if (r.status === target) return {id:r.id};
  check(available.includes(r.status),'当前进度不支持此操作，请刷新后查看');
  if (target === 'refunded') {
    if(a.note)r.note=text(a.note,360);
    if(r.requiresReturn)note(r,'退件已签收，验收通过');
    note(r,o.fulfillment==='platform'?'平台已核准退款':name+'退款成功（模拟回传）');
    settleRefund(s,o,r);
    return {id:r.id};
  }
  if (a.type === 'after.return') {
    r.carrier=text(a.carrier,40); r.tracking=text(a.tracking,60);
    check(r.carrier && r.tracking,'请填写寄回承运商和单号');
  }
  if (target === 'rejected') check(text(a.note),'请填写驳回原因');
  if (a.note) r.note = text(a.note,360);
  r.status = target;
  if (target === 'awaiting_return') r.returnAddress = name+'演示退货仓，上海市浦东新区锦绣路 100 号（模拟地址），收件人 商城售后，电话 13800000028';
  note(r,title);
  note(o,title);
  if(provider(o.fulfillment)&&['after.cancel','after.return'].includes(a.type))
    note(r,name+(a.type==='after.return'?'已收到寄回单号（模拟）':'已确认撤销（模拟）'));
  return {id:r.id};
}
function deliverRecharge(s,a) {
  const o = order(s,a.orderId);
  check(o.kind==='recharge','仅支持直充订单');
  if (o.delivery?.outcome === a.outcome && o.status !== 'processing') return {id:o.id};
  check(o.status==='processing', '充值状态已结束，请刷新查看');
  check(['success','partial','failed','resolve_partial'].includes(a.outcome),'未知的充值结果');
  if (a.outcome === 'partial') {
    if(o.delivery?.outcome !== 'partial') note(o,'部分到账，等待核实');
    o.delivery={outcome:'partial'};
  } else if (a.outcome === 'success') {
    o.status='completed'; o.delivery={outcome:'success'};
    note(o,'充值已全额到账');
  } else {
    const partial = a.outcome==='resolve_partial';
    check((o.delivery?.outcome==='partial') === partial,'部分到账需按核实的未交付金额退豆');
    const amount = partial ? integer(a.refundAmount,1,o.total-1,'核定退豆需小于原单总额') : o.total;
    if (partial) check(text(a.note),'请填写部分退豆核实说明');
    const first = o.items[0];
    const r = openAfter(s,o,{productId:first.productId,variant:first.variant,qty:partial?0:o.items.reduce((n,l)=>n+l.qty,0),
      items:partial?[]:o.items.map(l=>({productId:l.productId,skuId:l.skuId,variant:l.variant,qty:l.qty,amount:l.paid??l.qty*l.price})),
      amount,reason:partial ? '部分充值未到账' : '充值失败',note:text(a.note)});
    o.delivery={outcome:a.outcome}; o.status='completed';
    settleRefund(s,o,r);
  }
  return {id:o.id};
}
// Logistics and audit events update the view but do not invalidate product edits.
function catalogCurrent(s,a){
  return a.version===undefined||(a.version<=(s.version)&&a.version>=(s.catalogChangedAt??s.version));
}
function editDictionary(s,a){
  const {kind,entry={}}=a;
  check(kind==='category'||kind==='productType','请选择经营类目或商品类型');
  check(catalogCurrent(s,a),'数据已变化，请重新编辑');
  const rows=s.dictionary[kind];
  const removing=a.type==='dictionary.delete',key=removing?a.id:entry.id;
  const old=key?lookup(rows,key,'字典项不存在'):null;
  const refs=old?references(s,kind,key):[];
  if(removing){
    check(old,'请选择删除项');
    check(!refs.length,'正在使用，不能删除：'+refs.join('、'));
    s.dictionary[kind]=rows.filter(row=>row!==old);
    return {id:key};
  }
  const name=text(entry.name,32);
  check(name,'请填写名称');
  const canonical=value=>value.toLowerCase().replace(/\s/g,'');
  check(!rows.some(row=>row!==old&&canonical(row.name)===canonical(name)),'名称重复');
  const enabled=entry.enabled??old?.enabled??true;
  check(typeof enabled==='boolean','状态无效');
  const item={id:old?.id||id(kind==='category'?'CAT':'TYPE'),name,enabled,
    sort:integer(entry.sort??old?.sort??10,0,99999,'排序须为 0 至 99999 的整数')};
  if(kind==='productType'){
    item.subtype=entry.subtype||old?.subtype;
    check(Object.hasOwn(templates,item.subtype),'请选择交付方式');
    check(!refs.length||old.subtype===item.subtype,'已有商品或渠道映射，不能更改交付方式');
  }
  if(old)Object.assign(old,item);else rows.push(item);
  rows.sort((a,b)=>a.sort-b.sort);
  for(const p of s.products)assignLabels(s,p);
  return {id:item.id};
}
function classify(s,p,input){
  const category=categoryByKey(s,input.categoryId??input.category??p.categoryId);
  check(category&&(category.enabled||category.id===p.categoryId)&&
    (p.productSource!=='platform'||category.id!=='virtual'),'请选择有效的经营类目');
  const type=lookup(s.dictionary.productType,input.productTypeId??p.productTypeId??p.subtype,'商品类型无效');
  check(type.enabled||type.id===p.productTypeId,'商品类型已停用');
  check(type.subtype===p.subtype,'商品类型与交付方式不符');
  p.categoryId=category.id;
  p.productTypeId=type.id;
  assignLabels(s,p);
}
function removeProduct(s,a){
  const p=product(s,a.productId);
  check(p.productSource==='channel','自营商品请使用下架');
  check(!p.removedAt,'商品已移除');
  check(catalogCurrent(s,a),'商品状态已变化，请重新确认');
  const removedAt=time(), skus=p.skus.filter(sk=>!sk.removedAt);
  const ids=new Set(skus.map(sk=>sk.id));
  const {removalSnapshot,removalHistory,...record}=p;
  if(removalSnapshot)p.removalHistory=[removalSnapshot,...(removalHistory||[])];
  p.removalSnapshot=structuredClone({...record,skus,removedAt,ratio:s.settings.ratio,
    orderCount:s.orders.filter(o=>o.items.some(i=>i.productId===p.id)).length});
  p.removedAt=removedAt;
  for(const sk of skus){
    sk.onSale=false;
    sk.removedAt=removedAt;
  }
  for(const g of s.groups)g.skuIds=g.skuIds.filter(id=>!ids.has(id));
  return {id:p.id,removedAt};
}
function saveProduct(s,a){
  const input=a.product||{};
  const existing=input.id?product(s,input.id):null;
  const p=existing||{id:id('SP'),productSource:'platform',kind:'physical',subtype:'physical',
    source:'平台自营',rulesText:'',redeemed:0,skus:[]};
  const local=p.productSource==='platform';
  check(!p.removedAt,'已移除商品请重新选品');
  check(catalogCurrent(s,a),'数据已变化，请关闭后重新编辑商品');
  classify(s,p,input);
  check(!input.productSource||input.productSource===p.productSource,'不能更改商品来源');
  p.name=text(input.name,60);
  check(p.name,'请填写商品名称');
  p.subtitle=text(input.subtitle,80);
  p.description=text(input.description,1200);
  p.brand=text(input.brand,30)||(local?'专家说':providerName(p.providerId)+'精选');
  p.sort=integer(input.sort,0,99999,'排序须为 0 至 99999 的整数');
  const cover=input.image||p.image||'/mail/assets/merch.webp';
  check(typeof cover==='string' && cover.length<=1500000 &&
    (/^\/mail\/assets\/[\w-]+\.webp$/.test(cover)||/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(cover)),'请使用有效的商品图片');
  const replaceCover=p.image!==cover;
  p.image=cover;
  check(Array.isArray(input.skus)&&input.skus.length>=1&&input.skus.length<=100,'请设置 1 至 100 个规格');
  const ids=new Set(), variants=new Set();
  const saved=input.skus.map((row,index)=>{
    const previous=row.id?lookup(p.skus,row.id,'规格已失效，请重新编辑'):null;
    check(!previous?.removedAt,'已移除规格请重新选品');
    check(local||previous,'渠道规格请从选品库添加');
    const skuId=previous?.id||id('SK');
    check(!ids.has(skuId),'请勿重复提交同一规格');
    ids.add(skuId);
    const sk=previous||{id:skuId,skuId,channelOnSale:true,freeShipping:true,deliveryReady:true};
    if(local){
      sk.variant=text(row.variant,64);
      check(sk.variant,'请填写第 '+(index+1)+' 个规格的名称');
      sk.attrs={'规格':sk.variant};
      sk.basePrice=decimalAmount(row.basePrice,0.01,1000000,'规格基价须为正数，最多两位小数');
      sk.stock=integer(row.stock,0,999999,'库存须为 0 至 999999 的整数');
      sk.minQty=integer(row.minQty,1,999,'起订量须为 1 至 999 的整数');
    }else{
      sk.baseOverride=row.baseOverride==null?null:decimalAmount(row.baseOverride,0.01,1000000,'计价基价须为正数，最多两位小数');
    }
    const key=sk.variant.toLowerCase().replace(/\s+/g,'');
    check(!variants.has(key),'规格名称重复，请区分不同规格');
    variants.add(key);
    if(local||replaceCover)sk.image=cover;
    sk.rule=row.rule==null?null:validateRule(row.rule);
    const quote=skuQuote(s,p,sk);
    check(typeof row.onSale==='boolean','请选择规格售卖状态');
    check(!row.onSale||quote.eligible||(!local&&previous?.onSale&&!previous.eligible),'规格「'+sk.variant+'」无法上架，'+quote.reasons.join('、'));
    sk.onSale=row.onSale;
    return sk;
  });
  for(const old of p.skus){
    if(ids.has(old.id)||old.removedAt)continue;
    check(local,'渠道规格不可删除，请下架');
    check(!s.orders.some(o=>o.items.some(i=>i.skuId===old.id)),'规格「'+old.variant+'」已有订单，请保留并下架');
    for(const g of s.groups)g.skuIds=g.skuIds.filter(k=>k!==old.id);
  }
  p.skus=[...saved,...p.skus.filter(sk=>sk.removedAt)];
  if(!existing)s.products.unshift(p);
  return {id:p.id};
}

function updateProduct(s,a) {
  const p=product(s,a.productId);
  check(!p.removedAt,'已移除商品请重新选品');
  check(catalogCurrent(s,a),'商品状态已变化，请重新确认');
  const changes = a.changes || {};
  if ('category' in changes||'categoryId' in changes||'productTypeId' in changes)classify(s,p,changes);
  if('onSale' in changes) {
    check(typeof changes.onSale==='boolean','上下架状态无效');
    const eligible=p.skus.filter(sk=>skuQuote(s,p,sk).eligible);
    check(!changes.onSale||eligible.length,'本商品没有可发布的规格');
    for(const sk of p.skus)sk.onSale=changes.onSale&&eligible.includes(sk);
  }
  check(!('price' in changes),'免疫豆由规格基价和定价设置计算');
  if('stock' in changes) {
    check(p.productSource==='platform','外部商品库存由供应商同步');
    const stock=integer(changes.stock,0,999999,'库存须为非负整数');
    const shared=p.skus[0].poolId;
    if(shared&&p.skus.every(sk=>sk.poolId===shared)) s.stockPools[shared]=stock;
    else {
      check(p.skus.length===1,'多规格库存请在具体 SKU 下修改');
      p.skus[0].stock=stock;
    }
  }
  if ('sort' in changes) p.sort=integer(changes.sort,0,99999,'排序须为非负整数');
  return {id:p.id};
}
function importProduct(s,a) {
  const offer=channelOfferPool.find(row=>row.offerId===a.offerId);
  check(offer,'渠道商品不存在');
  importBatch(s,{skuIds:offer.skus.map(sk=>sk.id),publish:false});
  return {id:offer.productId,imported:true};
}
function importBatch(s,a) {
  check(Array.isArray(a.skuIds)&&a.skuIds.length>0,'请勾选渠道规格');
  const selected=new Set(a.skuIds);
  const result={items:[],published:0,draft:0,existing:0};
  let supplier,firstProduct;
  for(const offer of offerView(s,channelOfferPool)){
    const matches=offer.skus.filter(sk=>selected.has(sk.id));
    if(!matches.length)continue;
    supplier??=offer.providerId;
    firstProduct??=offer.productId;
    check(offer.providerId===supplier,'不同供应商请分别选品');
    check(s.edition==='v3'||firstProduct===offer.productId,'本期一次仅可选择一款商品');
    let p=s.products.find(p=>p.id===offer.productId);
    if(!p){
      p=instantiateSpu(offer,[],Math.max(0,...s.products.map(p=>p.sort))+10,false);
      s.products.push(p);
    }
    for(const sk of matches) {
      let status='existing';
      const existing=p.skus.find(k=>k.id===sk.id);
      if(!existing||existing.removedAt){
        check(offer.mapped,'请先核对渠道商品的类目和类型映射或启用对应字典项');
        delete p.removedAt;
        const onSale=a.publish===true&&sk.eligible;
        status=onSale?'published':'draft';
        if(existing){
          delete existing.removedAt;
          existing.reselectedAt=time();
          existing.onSale=onSale;
        }else p.skus.push({...sk,imported:true,onSale});
      }
      result[status]++;
      result.items.push({skuId:sk.id,status,reasons:sk.reasons});
      selected.delete(sk.id);
    }
  }
  check(!selected.size,'部分渠道规格不存在，请刷新重选');
  return result;
}
function decimalAmount(value,min,max,title) {
  check(typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max&&
    Math.abs(value*100-Math.round(value*100))<0.000001,title);
  return value;
}
function validateRule(rule) {
  check(rule&&['fixed','percent'].includes(rule.mode),'请选择固定金额或百分比加价');
  return {mode:rule.mode,value:decimalAmount(rule.value,0,10000,'加价须在 0 至 10000 之间，最多两位小数')};
}
function applyPricing(s,a) {
  if(Object.hasOwn(a,'ratio'))s.settings.ratio=decimalAmount(a.ratio,0.01,10000,'比例须在 0.01 到 10000 之间，最多两位小数');
  if(a.globalRule)s.settings.globalRule=validateRule(a.globalRule);
  if(a.categoryRules) {
    const rules={};
    for(const [category,rule] of Object.entries(a.categoryRules)){
      const entry=categoryByKey(s,category);
      check(entry,'经营类目不存在');
      if(rule)rules[entry.id]=validateRule(rule);
    }
    s.settings.categoryRules=rules;
  }
  if(a.skuRules) {
    const map=new Map(s.products.flatMap(p=>p.skus.filter(sk=>!sk.removedAt).map(sk=>[sk.id,sk])));
    for(const [skuId,rule] of Object.entries(a.skuRules)){
      const sk=map.get(skuId);check(sk,'未找到用于定价的规格');
      sk.rule=rule===null?null:validateRule(rule);
    }
  }
  const changes=[];
  for(const p of s.products){
    for(const sk of p.skus){
      if(sk.removedAt)continue;
      const quote=skuQuote(s,p,sk);
      if(quote.quoteKey!==sk.quoteKey){
        changes.push({skuId:sk.id,name:p.name,variant:sk.variant,oldPrice:sk.price,newPrice:quote.price,oldSalePrice:sk.salePrice,newSalePrice:quote.salePrice});
      }
    }
  }
  return {changes,count:changes.length};
}
function skuChange(s,a) {
  const p=product(s,a.productId),sk=findSku(p,a),c=a.changes||{};
  check(!sk.removedAt,'已移除规格请重新选品');
  if('rule' in c) sk.rule=c.rule===null?null:validateRule(c.rule);
  if('stock' in c) {
    check(p.productSource==='platform','外部商品库存由供应商同步');
    sk.stock=integer(c.stock,0,999999,'库存须为非负整数');
  }
  if('onSale' in c) {
    check(typeof c.onSale==='boolean','上下架状态无效');
    const quote=skuQuote(s,p,sk);
    check(!c.onSale||quote.eligible,'暂不能发布：'+quote.reasons.join('、'));
    sk.onSale=c.onSale;
  }
  return {id:sk.id};
}
function syncChannel(s,a) {
  const offer=channelOfferPool.find(p=>p.skus.some(k=>k.id===a.skuId));
  check(offer,'该渠道 SKU 不存在');
  const last=s.channelChanges[offer.offerId]?.syncAt||offer.syncAt;
  check(!a.expectedSyncAt||a.expectedSyncAt===last,'渠道数据已更新，请重新核对后同步');
  const change={};
  if('basePrice' in a)change.basePrice=decimalAmount(a.basePrice,0,1000000,'渠道基价须为非负人民币金额，最多两位小数');
  if('stock' in a)change.stock=integer(a.stock,0,999999,'库存须为非负整数');
  if('channelOnSale' in a){check(typeof a.channelOnSale==='boolean','渠道状态无效');change.channelOnSale=a.channelOnSale;}
  s.channelChanges[a.skuId]={...s.channelChanges[a.skuId],...change};
  s.channelChanges[offer.offerId]={syncAt:new Date(Math.max(Date.now(),Date.parse(last)+1)).toISOString()};
  const p=s.products.find(p=>p.id===offer.productId),sk=p?.skus.find(x=>x.id===a.skuId);
  if(sk){
    if('stock' in change){
      const reserved=s.orders.filter(o=>o.status==='confirming')
        .flatMap(o=>o.items).filter(i=>i.skuId===sk.id).reduce((sum,i)=>sum+i.qty,0);
      sk.stockShortfall=Math.max(0,reserved-change.stock);
      change.stock=Math.max(0,change.stock-reserved);
    }
    if(sk.poolId&&'stock' in change&&change.stock!==s.stockPools[sk.poolId]){
      s.stockPools[sk.poolId]=Math.max(0,s.stockPools[sk.poolId]-change.stock);delete sk.poolId;
    }
    Object.assign(sk,change);p.syncAt=s.channelChanges[offer.offerId].syncAt;
  }
  return {id:a.skuId};
}
function saveGroup(s,a) {
  const g=a.group||{},old=g.id?s.groups.find(x=>x.id===g.id):null;
  const name=text(g.name,24);
  check(name,'请输入分组名称');
  check(['normal','topup','video','redpacket'].includes(g.type),'分组类型无效');
  check(!s.groups.some(x=>x.id!==g.id&&g.type!=='normal'&&x.type===g.type),'该专属入口已存在，可直接编辑');
  const skuIds=[...new Set(g.skuIds||[])],cats=[...new Set((g.categories||[]).map(key=>{
    const entry=categoryByKey(s,key);
    check(entry?.enabled||old?.categories.includes(key),'经营类目无效或已停用');
    return entry?.id||key;
  }))];
  const allSku=new Set(s.products.flatMap(p=>p.skus.filter(sk=>!sk.removedAt).map(sk=>sk.id)));
  check(skuIds.every(k=>allSku.has(k)),'所选 SKU 无效');
  const iconImage=g.iconImage??'';
  check(typeof iconImage==='string'&&iconImage.length<=200000&&
    (!iconImage||/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(iconImage)),'分组图标无效');
  const group={id:old?.id||id('GR'),name,type:g.type,icon:text(g.icon,36)||'package',iconImage,enabled:g.enabled!==false,
    sort:integer(g.sort??10,0,99999,'排序须为非负整数'),categories:cats,skuIds};
  if(old)Object.assign(old,group);else s.groups.push(group);
  return {id:group.id};
}
function bulkUpdate(s,a){
  check(Number.isInteger(a.expectedVersion)&&catalogCurrent(s,{version:a.expectedVersion}),'商品已变化，请重新勾选');
  check(Array.isArray(a.productIds)&&a.productIds.length,'请勾选商品');
  check(['publish','unpublish','remove'].includes(a.operation)&&provider(a.providerId),'请核对供应商及操作');
  const ids=new Set(a.productIds);
  for(const productId of ids){
    const p=product(s,productId);
    check(p.providerId===a.providerId,'不同供应商请分别操作');
    if(a.operation==='remove')removeProduct(s,{productId});
    else updateProduct(s,{productId,changes:{onSale:a.operation==='publish'}});
  }
  return {count:ids.size};
}
function dispatch(s,a) {
  switch(a.type) {
    case 'product.batch':return bulkUpdate(s,a);
    case 'provider.toggle':{
      const record=lookup(s.providers,a.providerId,'渠道不存在');
      check(typeof a.enabled==='boolean','渠道状态无效');
      if(record.enabled===a.enabled)return {id:record.id,changed:false};
      record.enabled=a.enabled;
      return {id:record.id};
    }
    case 'identity.set':
      check(['guest','unverified','verified'].includes(a.identity),'认证状态无效');
      s.identity=a.identity;
      return {identity:s.identity};
    case 'legacy.exchange':{
      check(s.edition==='v1','原福利商城仅开放历史订单');
      check(s.identity==='verified','请先登录并完成业务认证');
      check(s.balance>=500,'可用免疫豆不足');
      s.balance-=500;
      const row={id:id('WL'),createdAt:time(),uid:s.uid,total:500,balance:s.balance};
      s.legacyOrders.unshift(row);
      return {id:row.id};
    }
    case 'platform.mode':
      check(['success','failed','timeout'].includes(a.mode),'未知扣豆场景');
      s.platformMode=a.mode;
      return {mode:a.mode};
    case 'address.delete':{
      const row=lookup(s.addresses,a.id,'地址不存在');
      s.addresses=s.addresses.filter(r=>r.id!==a.id);
      if(row.isDefault&&s.addresses.length)s.addresses[0].isDefault=true;
      return {id:row.id};
    }
    case 'flash.save':case 'flash.end':case 'coupon.save':case 'coupon.stop':case 'coupon.add':case 'coupon.claim':
      return marketingAction(s,a,id);
    case 'cart.set':return changeCart(s,a);
    case 'address.save':return saveAddress(s,a);
    case 'order.create':return createOrder(s,a);
    case 'order.cancel':return cancelOrder(s,order(s,a.orderId));
    case 'order.resolve':{
      const o=order(s,a.orderId);
      return o.fulfillment==='platform'?settleDirect(s,o,a.outcome):settleChannel(s,o,a.outcome);
    }
    case 'channel.mode':
      check(['success','failed','timeout'].includes(a.mode),'未知渠道场景');
      s.channelMode=a.mode;
      return {mode:a.mode};
    case 'order.ship':return shipping(s,a);
    case 'order.channelShip':throw new ActionError('请按履约方同步物流，渠道发货不可手填');
    case 'channel.refresh':return refreshChannel(s,a);
    case 'order.export':{
      const ids=new Set(s.orders.map(o=>o.id));
      check(Array.isArray(a.orderIds)&&a.orderIds.length&&a.orderIds.every(id=>ids.has(id)),'请选择有效订单');
      return {count:a.orderIds.length};
    }
    case 'order.receive':case 'order.autoReceive':return receiveOrder(s,a);
    case 'order.deliver':return deliverRecharge(s,a);
    case 'after.create':return createAfter(s,a);
    case 'after.channelApprove':case 'after.channelReject':case 'after.note':
    case 'after.approve':case 'after.reject':case 'after.cancel':case 'after.return':case 'after.refund':case 'after.channelRefund':return handleAfter(s,a);
    case 'dictionary.save':case 'dictionary.delete':return editDictionary(s,a);
    case 'product.remove':return removeProduct(s,a);
    case 'product.save':return saveProduct(s,a);
    case 'product.update':return updateProduct(s,a);
    case 'product.import':return importProduct(s,a);
    case 'product.importBatch':return importBatch(s,a);
    case 'sku.update':return skuChange(s,a);
    case 'channel.sync':return syncChannel(s,a);
    case 'pricing.publish':return applyPricing(s,a);
    case 'group.save':return saveGroup(s,a);
    case 'group.delete':{
      const g=lookup(s.groups,a.id,'分组不存在');
      s.groups=s.groups.filter(x=>x!==g);return {id:a.id};
    }
    case 'settings.update': {
      check(typeof a.ratio==='number' && Number.isFinite(a.ratio) && a.ratio>=0.01 && a.ratio<=10000,'比例须在 0.01 到 10000 之间');
      applyPricing(s,a);
      return {ratio:a.ratio};
    }
    default:throw new ActionError('不支持的业务操作');
  }
}
export function transact(current,action) {
  current=migrateState(current);
  if(action?.type==='channel.poll'){
    const event=nextChannelEvent(current);
    if(!event||event.delay>0)return {state:current,result:{changed:false}};
    action=event.action;
  }
  check(action && typeof action === 'object' && typeof action.type === 'string','请求内容无效');
  if(current.edition!=='v3'){
    check(!/^(flash|coupon|provider)\.|^product\.batch$/.test(action.type)&&!action.couponId,'当前版本未开放此功能');
  }
  if(current.edition==='v1'){
    check(!/^(channel\.|product\.(remove|import)|order\.(channelShip|deliver)|after\.channel)/.test(action.type),'当前版本未开放此功能');
    if(action.type==='group.save')check(action.group?.type==='normal','当前仅支持普通分组');
    if(action.type==='dictionary.save'&&action.kind==='productType')check(!action.entry?.subtype||action.entry.subtype==='physical','当前仅支持实物');
  }
  if(action.type==='pricing.preview')return {state:current,result:applyPricing(structuredClone(current),action)};
  const mustDedup = ['order.create','after.create','coupon.claim','legacy.exchange'].includes(action.type);
  const requestId = text(action.requestId,120);
  if (mustDedup) check(requestId,'缺少提交编号，请重新进入确认页');
  const key = action.type + ':' + (action.type==='coupon.claim'?current.uid+':':'') + requestId;
  const fingerprint = JSON.stringify(action, (_,value)=>value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))) : value);
  if (requestId && Object.hasOwn(current.requests,key)) {
    const previous = current.requests[key];
    check(previous.fingerprint === fingerprint,'提交编号已用于另一笔不同的请求');
    return {state:current,result:previous.result};
  }
  const state=structuredClone(current);
  const result=dispatch(state,action);
  if(result.changed===false)return {state:current,result};
  updateSummaries(state);
  recordOperation(current,state,action,result);
  if (requestId) state.requests[key]={fingerprint,result};
  state.version++;
  const affectsCatalog=/^(product|dictionary|pricing|settings|sku|group|provider)\./.test(action.type)||
    ['order.create','order.cancel','order.resolve','after.refund','after.channelRefund','channel.sync'].includes(action.type);
  state.catalogChangedAt=affectsCatalog?state.version:(current.catalogChangedAt??current.version);
  return {state,result};
}
