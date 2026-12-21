const randomUUID = () => globalThis.crypto.randomUUID();
import { channelOfferPool } from './seed.js';
import { groupNames, instantiateSpu, offerView, skuQuote, updateSummaries, upgradeCatalog } from './catalog.js';

const categories = groupNames;
const closedAfter = ['cancelled', 'refunded', 'rejected'];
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
const activeRequests = (s, o) => s.aftersales.filter(r => r.orderId === o.id && !closedAfter.includes(r.status));
function note(row, title) {
  row.updatedAt = time();
  row.timeline.push({title, time:row.updatedAt});
}
function postLedger(s, o, delta, title) {
  check(s.balance + delta >= 0, '可用免疫豆不足，还差 ' + (-(s.balance + delta)) + ' 豆');
  s.balance += delta;
  s.ledger.unshift({id:id('LS'),orderId:o.id,delta,balance:s.balance,title,createdAt:time()});
}
export const migrateState=s=>upgradeCatalog(s,channelOfferPool);
export function publicState(input) {
  const s=migrateState(input);
  const { requests,channelChanges,stockPools,...view } = s;
  return {...view,channelOffers:offerView(s,channelOfferPool)};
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
  check(Array.isArray(a.items) && a.items.length > 0 && a.items.length <= 50, '一次兑换须选择 1 到 50 项商品');
  const requestedStock = new Map();
  const items = [];
  let kind,subtype;
  for (const item of a.items) {
    const p = product(s,item.productId);
    const sk=findSku(p,item),variant=sk.variant;
    check(sk.onSale && sk.eligible, '商品或规格已失效：'+(sk.reasons.join('、')||'已下架'));
    const qty = integer(item.qty,1,999,'请确认兑换数量');
    check(qty>=sk.minQty,'未达到规格起订量');
    check(item.price===sk.price && (!item.quoteKey || item.quoteKey===sk.quoteKey),'商品豆价或报价已变动，请重新确认');
    check(!subtype || subtype===p.subtype, '不同交付方式的商品请分开结算');
    kind = p.kind;subtype=p.subtype;
    const stockId=sk.poolId||sk.id;
    const used = (requestedStock.get(stockId) || 0) + qty;
    check(sk.stock >= used, '库存不足：' + p.name);
    requestedStock.set(stockId,used);
    const line = items.find(row => row.skuId===sk.id);
    if (line) line.qty += qty;
    else items.push({productId:p.id,skuId:sk.id,name:p.name,image:sk.image,variant,qty,price:sk.price,refundedQty:0,
      subtype:p.subtype,rulesText:p.rulesText,basePrice:sk.basePrice,salePrice:sk.salePrice,rule:{...sk.effectiveRule},
      ratio:s.settings.ratio,quoteKey:sk.quoteKey});
  }
  const address = kind === 'physical' ? lookup(s.addresses,a.addressId,'请选择收货地址') : null;
  if (address) check(!/(新疆|西藏|香港|澳门|台湾)/.test(address.region), '该地区暂不支持包邮兑换，请更换收货地址');
  const account = kind === 'recharge' ? text(a.account,32) : '';
  if (kind === 'recharge') check(/^1\d{10}$/.test(account), '请输入正确的 11 位充值手机号');
  const total = items.reduce((sum,line) => sum + line.price * line.qty,0);
  check(s.balance >= total, '可用免疫豆不足，还差 ' + (total-s.balance) + ' 豆');
  const createdAt = time();
  const key = id('EX');
  const o = {id:key,channelId:'MG' + key.slice(2),source:'native',customer:'林晓',kind,subtype:items[0].subtype,
    status:kind === 'physical' ? 'pending_ship' : kind === 'card' ? 'completed' : 'processing',
    items,total,refunded:0,createdAt,updatedAt:createdAt,address:address ? {...address} : null,account,
    shipment:null,delivery:null,timeline:[{title:'兑换成功，免疫豆已扣除',time:createdAt}]};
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
  s.orders.unshift(o);
  postLedger(s,o,-total,'商品兑换 · ' + items[0].name);
  for (const line of items) {
    const p=product(s,line.productId);
    changeStock(s,findSku(p,line),-line.qty);
    p.redeemed+=line.qty;
  }
  if (a.fromCart) {
    for (const line of items) {
      const row = s.cart.find(c => sameLine(c,line));
      if (row) row.qty -= line.qty;
    }
    s.cart = s.cart.filter(row => row.qty > 0);
  }
  return {id:key};
}
function shipping(s,a) {
  const o = order(s,a.orderId);
  const carrier = text(a.carrier,40);
  const tracking = text(a.tracking,60);
  check(o.kind === 'physical', '此订单没有实物物流');
  if (o.shipment?.carrier === carrier && o.shipment?.tracking === tracking) return {id:o.id};
  check(o.status === 'pending_ship' && !activeRequests(s,o).length,'订单当前不可发货，请检查售后状态');
  check(carrier && tracking,'请填写承运商与物流单号');
  o.shipment = {carrier,tracking};
  o.status = 'shipped';
  note(o,'商品已发出 · ' + carrier);
  return {id:o.id};
}
function openAfter(s,o,fields) {
  const createdAt = time();
  const r = {id:id('AS'),orderId:o.id,status:'requested',createdAt,updatedAt:createdAt,
    requiresReturn:false,carrier:'',tracking:'',note:'',timeline:[{title:'已提交售后申请',time:createdAt}],...fields};
  s.aftersales.unshift(r);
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
    return {productId:row.productId,skuId:row.skuId,variant:row.variant,qty};
  });
  const amount = items.reduce((n,part)=>n+part.qty*o.items.find(r=>sameLine(r,part)).price,0);
  const r = openAfter(s,o,{productId:line.productId,skuId:line.skuId,variant:line.variant,qty:items.reduce((n,x)=>n+x.qty,0),
    items,amount,reason,requiresReturn:!whole});
  return {id:r.id};
}
function settleRefund(s,o,r) {
  check(r.amount>0 && o.refunded+r.amount<=o.total,'退豆金额超过原单剩余实扣');
  for (const part of r.items) {
    const line = o.items.find(row => sameLine(row,part));
    check(line && part.qty <= line.qty-line.refundedQty,'退货数量超过原单可退数');
    line.refundedQty += part.qty;
    if (o.kind === 'physical') {
      const p = product(s,part.productId);
      const sk=p.skus.find(k=>k.id===line.skuId||k.variant===line.variant);
      if(sk)changeStock(s,sk,part.qty);
      p.redeemed = Math.max(0,p.redeemed-part.qty);
    }
  }
  postLedger(s,o,r.amount,'售后退豆 · ' + (o.items.find(l=>l.productId===r.productId)?.name || o.items[0].name));
  s.ledger[0].afterId = r.id;
  o.refunded += r.amount;
  if (o.refunded === o.total) o.status = 'refunded';
  r.status = 'refunded';
  note(r,'免疫豆已到账');
  note(o,'售后退豆到账 · ' + r.amount + ' 豆');
}
function handleAfter(s,a) {
  const r = after(s,a.afterId);
  const o = order(s,r.orderId);
  const transitions = {
    'after.approve':[['requested'],r.requiresReturn ? 'awaiting_return' : 'approved','售后审核已通过'],
    'after.reject':[['requested'],'rejected','售后申请已驳回'],
    'after.cancel':[['requested','awaiting_return'],'cancelled','用户已撤销售后'],
    'after.return':[['awaiting_return'],'returned','已填写寄回物流'],
    'after.refund':[['returned','approved'],'refunded','免疫豆已到账'],
  };
  const [available,target,title] = transitions[a.type];
  if (r.status === target) return {id:r.id};
  check(available.includes(r.status),'当前进度不支持此操作，请刷新后查看');
  if (a.type === 'after.refund') {
    settleRefund(s,o,r);
    return {id:r.id};
  }
  if (a.type === 'after.return') {
    r.carrier=text(a.carrier,40); r.tracking=text(a.tracking,60);
    check(r.carrier && r.tracking,'请填写寄回承运商和单号');
  }
  if (a.type === 'after.reject') check(text(a.note),'请填写驳回原因');
  if (a.note) r.note = text(a.note,360);
  r.status = target;
  if (target === 'awaiting_return') r.returnAddress = '演示退货仓，上海市浦东新区锦绣路 100 号（模拟地址），收件人 商城售后，电话 13800000028';
  note(r,title);
  note(o,title);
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
      items:partial?[]:o.items.map(l=>({productId:l.productId,variant:l.variant,qty:l.qty})),
      amount,reason:partial ? '部分充值未到账' : '充值失败',note:text(a.note)});
    o.delivery={outcome:a.outcome}; o.status='completed';
    settleRefund(s,o,r);
  }
  return {id:o.id};
}
function updateProduct(s,a) {
  const p=product(s,a.productId);
  const changes = a.changes || {};
  if ('category' in changes) { check(categories.includes(changes.category),'分组不存在'); p.category=changes.category; }
  if('onSale' in changes) {
    check(typeof changes.onSale==='boolean','上下架状态无效');
    const eligible=p.skus.filter(sk=>skuQuote(s,p,sk).eligible);
    check(!changes.onSale||eligible.length,'本商品没有可发布的规格');
    for(const sk of p.skus)sk.onSale=changes.onSale&&eligible.includes(sk);
  }
  if('price' in changes) {
    const price=integer(changes.price,1,10000000,'豆价须为正整数');
    for(const sk of p.skus){
      sk.legacyPrice=price;sk.legacyQuoteKey=skuQuote(s,p,sk).quoteKey.split(':').slice(0,-1).join(':');
    }
  }
  if('stock' in changes) {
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
  for(const offer of offerView(s,channelOfferPool)){
    const matches=offer.skus.filter(sk=>selected.has(sk.id));
    if(!matches.length)continue;
    let p=s.products.find(p=>p.id===offer.productId);
    if(!p){
      p=instantiateSpu(offer,[],Math.max(0,...s.products.map(p=>p.sort))+10,false);
      s.products.push(p);
    }
    for(const sk of matches) {
      let status='existing';
      if(!p.skus.some(k=>k.id===sk.id)){
        const onSale=a.publish===true&&sk.eligible;
        status=onSale?'published':'draft';
        p.skus.push({...sk,imported:true,onSale});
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
      check(categories.includes(category),'经营类目不存在');
      if(rule)rules[category]=validateRule(rule);
    }
    s.settings.categoryRules=rules;
  }
  if(a.skuRules) {
    const map=new Map(s.products.flatMap(p=>p.skus.map(sk=>[sk.id,sk])));
    for(const [skuId,rule] of Object.entries(a.skuRules)){
      const sk=map.get(skuId);check(sk,'未找到用于定价的规格');
      sk.rule=rule===null?null:validateRule(rule);
    }
  }
  const changes=[];
  for(const p of s.products){
    for(const sk of p.skus){
      const quote=skuQuote(s,p,sk);
      if(quote.quoteKey!==sk.quoteKey){
        changes.push({skuId:sk.id,name:p.name,variant:sk.variant,oldPrice:sk.price,newPrice:quote.price,oldSalePrice:sk.salePrice,newSalePrice:quote.salePrice});
        delete sk.legacyPrice;delete sk.legacyQuoteKey;
      }
    }
  }
  return {changes,count:changes.length};
}
function skuChange(s,a) {
  const p=product(s,a.productId),sk=findSku(p,a),c=a.changes||{};
  if('rule' in c) sk.rule=c.rule===null?null:validateRule(c.rule);
  if('stock' in c) {
    const qty=integer(c.stock,0,999999,'库存须为非负整数');
    if(sk.poolId && qty!==s.stockPools[sk.poolId]){
      check(qty<=s.stockPools[sk.poolId],'独立分配量不能超过旧共享库存池，请通过渠道同步补充库存');
      s.stockPools[sk.poolId]-=qty;delete sk.poolId;
    }
    sk.stock=qty;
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
  const change={};
  if('basePrice' in a)change.basePrice=decimalAmount(a.basePrice,0,1000000,'渠道基价须为非负人民币金额，最多两位小数');
  if('stock' in a)change.stock=integer(a.stock,0,999999,'库存须为非负整数');
  if('channelOnSale' in a){check(typeof a.channelOnSale==='boolean','渠道状态无效');change.channelOnSale=a.channelOnSale;}
  s.channelChanges[a.skuId]={...s.channelChanges[a.skuId],...change};
  s.channelChanges[offer.offerId]={syncAt:time()};
  const p=s.products.find(p=>p.id===offer.productId),sk=p?.skus.find(x=>x.id===a.skuId);
  if(sk){
    if(sk.poolId&&'stock' in change&&change.stock!==s.stockPools[sk.poolId]){
      s.stockPools[sk.poolId]=Math.max(0,s.stockPools[sk.poolId]-change.stock);delete sk.poolId;
    }
    if('basePrice' in change&&sk.basePrice!==change.basePrice){delete sk.legacyQuoteKey;delete sk.legacyPrice;}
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
  const skuIds=[...new Set(g.skuIds||[])],cats=[...new Set(g.categories||[])];
  const allCats=new Set(channelOfferPool.flatMap(p=>[p.category,p.subcategory]));
  const allSku=new Set(s.products.flatMap(p=>p.skus.map(sk=>sk.id)));
  check(cats.every(c=>allCats.has(c))&&skuIds.every(k=>allSku.has(k)),'所选类目或 SKU 无效');
  const group={id:old?.id||id('GR'),name,type:g.type,icon:text(g.icon,36)||'package',enabled:g.enabled!==false,
    sort:integer(g.sort??10,0,99999,'排序须为非负整数'),categories:cats,skuIds};
  if(old)Object.assign(old,group);else s.groups.push(group);
  return {id:group.id};
}
function dispatch(s,a) {
  switch(a.type) {
    case 'cart.set':return changeCart(s,a);
    case 'address.save':return saveAddress(s,a);
    case 'order.create':return createOrder(s,a);
    case 'order.ship':return shipping(s,a);
    case 'order.receive': {
      const o=order(s,a.orderId);
      if (o.status==='completed' && o.kind==='physical') return {id:o.id};
      check(o.status==='shipped','订单当前不可确认收货');
      o.status='completed'; note(o,'用户已确认收货'); return {id:o.id};
    }
    case 'order.deliver':return deliverRecharge(s,a);
    case 'after.create':return createAfter(s,a);
    case 'after.approve':case 'after.reject':case 'after.cancel':case 'after.return':case 'after.refund':return handleAfter(s,a);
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
  check(action && typeof action === 'object' && typeof action.type === 'string','请求内容无效');
  if(action.type==='pricing.preview')return {state:current,result:applyPricing(structuredClone(current),action)};
  const mustDedup = action.type === 'order.create' || action.type === 'after.create';
  const requestId = text(action.requestId,120);
  if (mustDedup) check(requestId,'缺少提交编号，请重新进入确认页');
  const key = action.type + ':' + requestId;
  const fingerprint = JSON.stringify(action, (_,value)=>value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))) : value);
  if (requestId && Object.hasOwn(current.requests,key)) {
    const previous = current.requests[key];
    check(previous.fingerprint === fingerprint,'提交编号已用于另一笔不同的请求');
    return {state:current,result:previous.result};
  }
  const state=structuredClone(current);
  const result=dispatch(state,action);
  updateSummaries(state);
  if (requestId) state.requests[key]={fingerprint,result};
  state.version++;
  return {state,result};
}
