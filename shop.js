import { connect, act, esc, icon } from './shared.js?v=4.0.0';
import { ShopBrowse, buyingSku, canBuy, productImage } from './shop-browse.js?v=4.0.0';
import { customerText } from './shop-copy.js?v=4.0.0';
import { walletEntries } from './ledger.js?v=4.0.0';
import { flashQuote, checkoutQuote, refundEstimate } from './marketing.js?v=4.0.0';
import { dealPrice, previewTime, updateClocks, flashPage, couponBook, couponCenter, ticketCount, couponChooser } from './shop-marketing.js?v=4.0.0';
import { activeAfter, canCloseOnReceipt, receiptDueAt } from './fulfillment.js?v=4.0.0';
import { edition, hasChannels, hasMarketing, withEdition, legacyMallUrl, legacyOrdersUrl } from './edition.js?v=4.0.0';

const app = document.querySelector('#shop');
const e = (value) => esc(String(value ?? ''));
const ic = (name, size = 20) => icon(name, size);
const fmt = (n) => Number(n || 0).toLocaleString('zh-CN');
const date = (s) =>
  s
    ? new Date(s).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '';
const money = (n) => `${fmt(n)} 免疫豆`;
const kinds = {physical:'实物配送',topup:'话费充值',video:'视频会员',redpacket:'红包兑换'};
const cartGroup = p => p.providerId+':'+p.subtype;
const workspace = e(withEdition('/mail/index.html'));
document.title=(hasChannels?'免疫豆商城':'IP 周边商城')+' · 听听专家说 '+edition.toUpperCase();

const orderStatus = {
  confirming:'确认中',
  failed:'兑换失败',
  cancelled:'已取消',
  pending_ship: '待发货',
  shipped: '待收货',
  completed: '已完成',
  refunded: '已退款',
  processing: '充值处理中',
};
const afterStatus = {
  requested: '待审核',
  awaiting_return: '待寄回',
  returned: '商家待签收',
  approved: '待退豆',
  refunded: '已退豆',
  rejected: '已驳回',
  cancelled: '已撤销',
  closed: '已关闭',
};
let state, busy = false, submitting=false;
let cardVisible = '',
  draft,
  notifyTimer,
  afterIntent = '';
let picked = new Set();
let initializedPicks = false;
let orderFilter = '全部';
let ticketTab='可使用';
let addressContext = '';
const startKey = 'expert-mall:checkout:'+edition;
try {
  draft = JSON.parse(sessionStorage.getItem(startKey));
} catch {}
const storeDraft = () => {
  if (draft) sessionStorage.setItem(startKey, JSON.stringify(draft));
  else sessionStorage.removeItem(startKey);
};
const route = () => (location.hash.slice(1).split('?')[0] || 'home').split('/').map(decodeURIComponent);
const afterOrigin = () => new URLSearchParams(location.hash.split('?')[1]).get('from');
const nav = (path) => {
  if ((location.hash.slice(1) || 'home') === path) render();
  else location.hash = path;
};
const routeButton = (to, label, cls = '') =>
  `<button class="${cls}" data-to="${e(to)}">${label}</button>`;
const cmd = (name, label, cls = '', attrs = '') =>
  `<button class="${cls}" data-cmd="${name}" ${attrs}>${label}</button>`;
const empty = (symbol, title, detail, button = '') =>
  `<div class="empty">${ic(symbol, 31)}<h3>${e(title)}</h3><p class="sub">${e(detail)}</p>${button}</div>`;
const price = (n) => `<span class="price"><strong>${fmt(n)}</strong><small>免疫豆</small></span>`;
const header = (title, back = 'home') =>
  `<header class="titlebar">${cmd('back', ic('chevron-left'), 'icon-btn', `aria-label="返回" data-fallback="${e(back)}"`)}<h1>${e(title)}</h1><span class="balance-space"></span></header>`;
const kv = (label, value) => `<div class="kv"><span>${e(label)}</span><span>${value}</span></div>`;
const link = (to, symbol, label, extra = '') =>
  routeButton(
    to,
    `<span class="link-row">${ic(symbol, 18)}${e(label)}</span><span class="tiny-action">${extra}${ic('chevron-right', 16)}</span>`,
    'list-row',
  );
const takebar = (markup) => `<div class="takebar">${markup}</div>`;
const lineKey = i => i.skuId || JSON.stringify([i.productId, i.variant]);
const sameSku = (a,b) => a.skuId && b.skuId ? a.skuId===b.skuId : a.productId===b.productId && a.variant===b.variant;
const byId = (id) => state.products.find((p) => p.id === id);
const byOrder = (id) => state.orders.find(o => o.id === id) || state.orderExamples.find(o => o.id === id);
const byAfter = (id) => state.aftersales.find((a) => a.id === id);
const mask = (s) => String(s || '').replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
const uid = () =>
  globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const disabled = (condition) => (condition ? 'disabled' : '');
const field = (label, name, value = '', extra = '') =>
  `<label class="field">${e(label)}<input name="${name}" value="${e(value)}" required ${extra}></label>`;
function notice(text) {
  document.querySelector('#notices').innerHTML = `<div class="toast">${e(customerText(text))}</div>`;
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => document.querySelector('#notices').replaceChildren(), 2900);
}
function bar(active) {
  const count = state.cart.reduce((s, i) => s + i.qty, 0);
  const tabs = [
    ['home', 'store', '商城'],
    ['categories', 'grid-2x2', '分类'],
    ['cart', 'shopping-cart', '购物车'],
    ['me', 'user-round', '我的'],
  ];
  return `<nav class="bottom-nav" aria-label="商城导航">${tabs.map(([id, symbol, label]) => routeButton(id, `${ic(symbol, 20)}<span>${label}</span>${id === 'cart' && count ? `<b class="badge">${count}</b>` : ''}`, id === active ? 'active' : '')).join('')}</nav>`;
}
function stepper(name, value, max, attrs = '', min = 1) {
  return `<div class="quantity">${cmd(name, ic('minus', 13), '', `aria-label="减少数量" data-step="-1" ${attrs} ${disabled(value <= min)}`)}<span>${value}</span>${cmd(name, ic('plus', 13), '', `aria-label="增加数量" data-step="1" ${attrs} ${disabled(value >= max)}`)}</div>`;
}
const guest = () => state.identity==='guest';
const accessAction = () => guest()?'去登录':'去认证';
const requireIdentity = () => ['guest','unverified'].includes(state.identity);
function identityAction() {
  const title=guest()?'请先登录专家说':'请先完成专家说认证';
  return `<section class="identity-action"><span>${ic('shield-check',20)}${title}</span>${cmd('identify',accessAction(),'primary')}</section>`;
}
function externalLink(url, fallback, label, cls='') {
  if(!url)return routeButton(fallback,label,cls);
  return `<a href="${e(url)}" class="${cls}" rel="noreferrer">${label}</a>`;
}
function legacyLink(){
  return externalLink(legacyOrdersUrl,'legacy-orders',`<span class="link-row">${ic('history',18)}${hasChannels?'原福利商城订单与售后':'福利商城订单与售后'}</span>${ic('chevron-right',16)}`,'list-row');
}
function beanCenter(){
  const entry=(title,subtitle,img)=>`<img src="${img}" alt=""><span class="grow"><strong>${title}</strong><small>${subtitle}</small></span>${ic('chevron-right',20)}`;
  const name=hasChannels?'免疫豆商城':'专家说 IP 周边商城';
  const modes=[['verified','已认证'],['unverified','未认证'],['guest','未登录']];
  return `<section class="bean-center">
    <header class="row"><div class="brand"><span class="brand-tile">${ic('audio-lines',24)}</span><h1>我的免疫豆</h1></div>
      <a href="${workspace}" class="icon-btn" aria-label="返回工作台" title="返回工作台">${ic('layout-dashboard',20)}</a></header>
    <div class="bean-balance"><span>${ic('coins',16)} 可用免疫豆</span>
      <div class="row"><b>${guest()?'登录后查看':fmt(state.balance)}</b>${guest()?cmd('identify','去登录','soft'):routeButton('wallet?from=beans','收支明细 '+ic('chevron-right',16),'bean-details')}</div>
      ${guest()?'':`<small>UID ${e(state.uid)} · ${state.identity==='verified'?'已认证':'未认证'}</small>`}
    </div>
    <h2>免疫豆兑换</h2>
    ${routeButton('home',entry(name,hasChannels?'精选好物与生活权益':'纪念杯、帆布袋、笔记本','/mail/assets/mug.webp'),'mall-entry')}
    ${hasChannels?'':externalLink(legacyMallUrl,'legacy',entry('免疫豆福利商城','日用好物与会员权益','/mail/assets/headphones.webp'),'mall-entry')}
    <h2>订单服务</h2>
    ${link('orders','shopping-bag',hasChannels?'我的兑换订单':'IP 周边订单')}
    ${legacyLink()}
    <details class="identity-settings"><summary>${ic('settings',16)} 演示账号状态</summary>
    <div>${modes.map(([value,label])=>cmd('identity-mode',label,'',`data-id="${value}" aria-pressed="${state.identity===value}"`)).join('')}</div></details>
  </section>`;
}
function legacyCenter(ordersOnly){
  const title=ordersOnly?'福利商城订单与售后':'免疫豆福利商城';
  const records=state.legacyOrders||[];
  const old=state.orders.filter(o=>o.source==='legacy');
  return `${header(title,'beans')}<section class="pad">
    <p class="sub">原商城演示 · ${hasChannels?'仅提供历史订单及售后查询':'与 IP 周边商城共用免疫豆余额'}</p>
    ${guest()?'':kv('当前可用',money(state.balance))}
    ${!ordersOnly?`<div class="legacy-gift"><div>${ic('gift',32)}</div><h2>福利商城体验礼</h2><p class="sub">模拟兑换，仅用于体验账户余额变化</p>
      ${requireIdentity()?identityAction():cmd('legacy-buy','兑换 · 500 免疫豆','primary wide mt',disabled(state.balance<500))}
      ${!guest()&&state.balance<500?'<p class="sub mt">免疫豆不足</p>':''}</div>`:''}
    ${guest()?ordersOnly?identityAction():'':`<h2>原商城订单</h2>
      ${records.map(o=>`<div class="list-row"><div><strong>${e(o.name||'福利商城体验礼')}</strong>
        <p class="sub">${e(o.id)} · ${date(o.createdAt)}</p><small>${e(o.statusText||'兑换成功')}</small></div><b>${money(o.total)}</b></div>`).join('')}
      ${old.map(orderCard).join('')}
      ${!records.length&&!old.length?empty('receipt-text','暂无历史订单','福利商城的订单和售后进度会在这里显示。'):''}`}
    ${routeButton('beans','返回我的免疫豆','line-button wide mt')}
  </section>`;
}
function wallet() {
  const rows=walletEntries(state);
  if(!hasChannels){
    rows.push(...state.legacyOrders.map(o=>({title:'福利商城兑换 · 体验礼',amount:-o.total,createdAt:o.createdAt})));
    rows.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  }
  return `${header('我的免疫豆', afterOrigin()==='beans'?'beans':'me')}
    <div class="wallet-block"><span class="minor">可用免疫豆</span><br><b>${fmt(state.balance)}</b></div>
    <div class="pad"><h2>收支明细</h2>${rows.map(l=>`<div class="list-row">
      <div class="grow"><div class="label-name">${e(l.title)}</div><div class="sub">${e(date(l.createdAt))}</div></div>
      <strong class="${l.amount>0?'ledger-plus':''}">${l.amount>0?'+':''}${fmt(l.amount)}</strong>
    </div>`).join('')||'<p class="sub mt">暂无商城收支记录</p>'}</div>`;
}
function me() {
  if(guest())return `${header('我的','home')}${identityAction()}<div class="pad">${link('beans','coins','我的免疫豆')}</div>${bar('me')}`;
  return `<div class="pad profile"><span class="avatar">${ic('user-round')}</span><div><h1>专家说商城会员</h1><p class="sub">UID ${e(state.uid)}</p></div></div><div class="wallet-block row"><div><span class="minor">我的免疫豆</span><br><b>${fmt(state.balance)}</b></div>${routeButton('wallet', '收支明细 ' + ic('chevron-right', 14), 'tiny-action')}</div>
  <section class="section"><div class="section-head"><h2>我的兑换</h2>${routeButton('orders', '全部订单 ' + ic('chevron-right', 14), 'tiny-action')}</div><div class="mini-grid">${[
    ['待发货', 'package'],
    ['待收货', 'truck'],
    ['售后', 'rotate-ccw'],
    ['已完成', 'package-check'],
  ]
    .map(([f, i]) => cmd('my-filter', `${ic(i, 21)}${e(f)}`, '', `data-filter="${f}"`))
    .join(
      '',
    )}</div></section><section class="section">${hasMarketing?link('my-coupons','ticket','我的优惠券',ticketCount(state)+' 张可用'):''}
      ${link('addresses', 'map-pin', '收货地址')}${link('afters?from=me', 'rotate-ccw', '我的售后')}
      ${link('beans','coins','我的免疫豆') }${hasChannels?legacyLink():''}
      <a href="${workspace}" class="list-row"><span class="link-row">${ic('layout-dashboard', 18)}演示工作台</span>${ic('chevron-right', 16)}</a></section>${bar('me')}`;
}
function cartProblem(sku, qty) {
  if (!sku?.onSale || sku.channelOnSale === false) return '规格已下架';
  if (sku.stock < qty || sku.stock < sku.minQty) return '库存不足，剩余 ' + fmt(sku.stock) + ' 件';
  if (qty < sku.minQty) return fmt(sku.minQty) + ' 件起兑';
  return canBuy(sku) ? '' : '暂不可兑换';
}
function pickedItems(group) {
  return state.cart.filter(i => {
    const p = byId(i.productId);
    return cartGroup(p) === group && picked.has(lineKey(i)) && !cartProblem(buyingSku(p,i), i.qty);
  });
}
function cartLine(i) {
  const p = byId(i.productId), sku = buyingSku(p,i);
  const attrs = `data-id="${e(p.id)}" data-v="${e(i.variant)}" data-sku="${e(i.skuId || '')}"`;
  const problem = cartProblem(sku, i.qty);
  const offer=hasMarketing?flashQuote(state,p,sku):null;
  const on = !problem && picked.has(lineKey(i));
  const changes = [];
  if(offer?.active&&offer.reason&&!problem)changes.push(offer.reason+'，当前为普通价');
  if (sku && sku.variant !== i.variant) changes.push('原规格 ' + i.variant);
  if (sku && sku.price !== i.price) changes.push('原价 ' + money(i.price));
  if (problem) changes.push(problem);
  const controls = canBuy(sku) ? stepper('cart-qty', i.qty, Math.min(999,sku.stock), attrs, sku.minQty) : '';
  return `<div class="cart-line">
    ${cmd('pick', on ? ic('check', 12) : '', `tick ${on ? 'on' : ''}`, `${attrs} aria-label="选择${e(p.name)}" aria-pressed="${on}" ${disabled(!!problem)}`)}
    <img class="thumb" src="${productImage(sku?.image, p.image)}" alt="">
    <div class="grow">${routeButton(`product/${p.id}?sku=${encodeURIComponent(i.skuId || '')}&from=cart`, e(p.name), 'label-name')}
      <div class="sub">${e(sku?.variant || i.variant)}</div>${sku?dealPrice(sku,offer):price(i.price)}${offer?.active&&!offer.reason?'<span class="sale-label">秒杀</span>':''}
      ${previewTime(offer)?`<div class="sale-preview">${previewTime(offer)}</div>`:''}
      ${changes.map(change=>`<div class="minor danger-text">${e(change)}</div>`).join('')}</div>
    <div class="cart-tools">${controls}${cmd('remove', '移除', 'tiny-action', attrs)}</div></div>`;
}
function cartSection([group,rows], index, groups) {
  const type=byId(rows[0].productId).subtype;
  const sameType=groups.filter(([,items])=>byId(items[0].productId).subtype===type);
  const label=sameType.length===1?kinds[type]:(type==='physical'?'配送包裹':kinds[type])+' '+(sameType.indexOf(groups[index])+1);
  const selected = pickedItems(group);
  const {total,error}=selected.length?checkoutQuote(state,selected,''):{total:0,error:''};
  const count = selected.reduce((sum,i) => sum + i.qty, 0);
  const icon = type==='physical' ? 'package' : 'ticket';
  return `<section class="section"><h2 class="group-title">${ic(icon, 17)}${label}</h2>
    ${rows.map(cartLine).join('')}
    ${error?`<p class="notice warning">${e(error)}</p>`:''}
    <div class="row mt"><div><span class="minor">合计</span>${price(total)}</div>
      ${cmd('checkout-cart', `去结算 (${count})`, 'primary', `data-group="${e(group)}" ${disabled(!count||!!error)}`)}</div></section>`;
}
function cart() {
  const buckets=new Map();
  for(const item of state.cart){
    const p=byId(item.productId);
    if(!p)continue;
    const group=cartGroup(p);
    if(!buckets.has(group))buckets.set(group,[]);
    buckets.get(group).push(item);
  }
  const groups=[...buckets];
  return `<div class="pad row"><h1>购物车</h1><span class="sub">${state.cart.reduce((s, i) => s + i.qty, 0)} 件商品</span></div>${
    !groups.length
      ? empty(
          'shopping-cart',
          '购物车还是空的',
          '去挑选喜欢的商品，再一起兑换。',
          routeButton('home', '去逛商城', 'primary'),
        )
      : groups.map(cartSection).join('')
  }${bar('cart')}`;
}
function setOffer(target,choice=hasMarketing?'auto':''){
  const quote=checkoutQuote(state,target.items,choice);
  if(quote.error)return quote.error;
  target.requestId=uid();
  target.choice=choice;
  target.promotionKey=quote.key;
  target.couponId=quote.couponId;
  target.quotedTotal=quote.total;
  return '';
}
function currentOffer(){
  const quote=checkoutQuote(state,draft.items,draft.choice);
  const quotes=draft.items.map(i=>buyingSku(byId(i.productId),i));
  const invalid=draft.items.some((i,n)=>!!cartProblem(quotes[n],i.qty));
  const stale=!invalid&&(quote.key!==draft.promotionKey||draft.items.some((i,n)=>{
    const sku=quotes[n];
    return sku.price!==i.price||sku.variant!==i.variant||sku.quoteKey!==i.quoteKey;
  }));
  return {quote,stale,invalid};
}
function beginCheckout(items, fromCart, phone) {
  const products = items.map((i) => byId(i.productId));
  const skus = products.map((p,i)=>buyingSku(p,items[i]));
  if (!items.length || skus.some((s, i) => !canBuy(s) || s.stock < items[i].qty || items[i].qty<s.minQty))
    return notice('商品库存或上架状态已变化，请调整后重试');
  if (new Set(products.map(cartGroup)).size > 1)
    return notice('不同包裹或交付方式的商品请分开结算');
  const pending = {
    items: items.map((i,n) => ({productId:products[n].id,skuId:skus[n].id,variant:skus[n].variant,qty:i.qty,price:skus[n].price,quoteKey:skus[n].quoteKey})),
    fromCart,
    kind: products[0].kind,
    addressId: state.addresses.find((a) => a.isDefault)?.id || state.addresses[0]?.id || '',
    account: phone?.number || '',
    accountConfirmed: !!phone?.confirmed,
  };
  const error=setOffer(pending);
  if(error)return notice(error);
  draft=pending;
  storeDraft();
  nav('checkout');
}
function addressText(a) {
  if (!a) return '<span class="sub">请选择收货地址</span>';
  return `<div class="label-name">${e(a.name)} <span class="minor">${e(mask(a.phone))}</span></div><div class="sub">${e(a.region)} ${e(a.detail)}</div>`;
}
function orderLine(i) {
  const p = byId(i.productId), sku=buyingSku(p,i);
  const sale=i.flashDiscount?`<p class="sale-label">秒杀 · ${e(i.flashName)}</p>`:'';
  const original=i.flashDiscount?`<del class="minor">${money(i.originalPrice)}</del>`:'';
  const allocation=i.couponDiscount?`<p class="sub">券抵 ${fmt(i.couponDiscount)} 豆 · 实付 ${fmt(i.paid)} 豆</p>`:'';
  return `<div class="order-line"><img class="thumb" src="${productImage(i.image, sku?.image, p?.image)}" alt=""><div class="grow"><div class="label-name">${e(i.name || p?.name)}</div><p class="sub">${e(i.variant)}</p>${price(i.price)}${original}${sale}${allocation}</div><span class="minor">×${i.qty}</span></div>`;
}
const restricted = (a) => /新疆|西藏|香港|澳门|台湾/.test((a?.region || '') + (a?.detail || ''));
function checkout() {
  if (!draft?.items?.length)
    return `${header('确认兑换')}${empty('shopping-bag', '暂无待结算商品', '先挑选商品再来确认。', routeButton('home', '去逛商城', 'primary'))}`;
  if(guest())return header('确认兑换',draft.fromCart?'cart':'home')+identityAction();
  const {quote,stale,invalid}=currentOffer();
  const {total}=quote;
  const lines=draft.items.map(i=>({...i,...quote.items.find(row=>row.skuId===i.skuId)}));
  const a = state.addresses.find((a) => a.id === draft.addressId);
  const physical = draft.kind === 'physical',
    recharge = draft.kind === 'recharge';
  const block = invalid
    ? '商品库存或上架状态已变化，请重新选择商品。'
    : quote.error ? quote.error
    : physical && restricted(a)
      ? '该地址暂不支持包邮，请更换收货地址。'
      : physical && !a
        ? '请先选择收货地址。'
        : total > state.balance
          ? `免疫豆不足，还差 ${fmt(total - state.balance)} 豆。`
          : '';
  return `${header('确认兑换', draft.fromCart ? 'cart' : 'home')}<section class="pad"><div class="section-head"><h2>${physical ? '收货信息' : recharge ? '充值账户' : '交付信息'}</h2></div>${physical ? cmd('checkout-address', `<div class="grow">${addressText(a)}</div>${ic('chevron-right', 17)}`, 'list-row') : recharge ? `${field('充值手机号', 'account', draft.account, 'inputmode="tel" maxlength="11" placeholder="请输入 11 位手机号"')}<label class="field checkbox"><input id="confirm-account" type="checkbox" ${draft.accountConfirmed ? 'checked' : ''}>已核对充值号码</label>` : '<p class="sub">兑换成功后，可在本单详情中查看卡密。</p>'}</section>
  <section class="section"><h2>兑换清单</h2>${lines.map(orderLine).join('')}</section>
  <section class="section"><h2>免疫豆明细</h2>
    ${kv(hasMarketing?'商品原价':'商品合计',money(quote.originalTotal))}
    ${quote.flashDiscount?kv('秒杀优惠','−'+money(quote.flashDiscount)):''}
    ${hasMarketing?couponChooser(quote,draft.choice,stale||invalid):''}
    ${quote.couponDiscount?kv('优惠券抵扣','−'+money(quote.couponDiscount)):''}
    ${physical?kv('配送费',restricted(a)?'该地址暂不可兑':'包邮'):''}
    ${kv('当前可用余额',money(state.balance))}
    ${total<=state.balance?kv('预计兑换后余额',money(state.balance-total)):''}
    ${quote.flashDiscount||quote.couponDiscount?'<p class="sub mt">兑换成功后，即使退款也不返还秒杀资格或优惠券。</p>':''}
  </section>
  <div class="pad">${block && !stale ? `<p class="notice warning">${e(block)}</p>` : ''}${stale ? `<p class="notice warning">规格或价格有变，请更新报价并重新确认。</p>` : ''}</div>
  ${takebar(`<div class="amount"><span>${stale?'上次报价':'应付'}</span><b>${money(stale?draft.quotedTotal??total:total)}</b></div>${stale ? cmd('requote', '更新报价', 'primary') : requireIdentity()?cmd('identify',accessAction(),'primary'):cmd('submit-order', submitting ? '提交中…' : '确认兑换', 'primary', disabled(submitting || !!block))}`)}`;
}
function addresses(editId = null) {
  if (editId !== null) {
    const a = state.addresses.find((i) => i.id === editId) || {};
    return `${header(a.id ? '编辑地址' : '新增地址', 'addresses')}<form class="pad" id="address-save" data-id="${e(a.id || '')}">${field('收货人', 'name', a.name, 'autocomplete="name" maxlength="30"')}${field('手机号', 'phone', a.phone, 'type="tel" inputmode="tel" pattern="[0-9]{11}" maxlength="11"')}${field('所在地区', 'region', a.region, 'placeholder="省 / 市 / 区县" maxlength="80"')}${field('详细地址', 'detail', a.detail, 'placeholder="街道、楼栋、门牌号" maxlength="160"')}<label class="field checkbox"><input name="isDefault" type="checkbox" ${a.isDefault || !state.addresses.length ? 'checked' : ''}>设为默认地址</label><button class="primary wide mt" type="submit">保存地址</button>${a.id?`<button type="button" data-cmd="address-delete" data-id="${e(a.id)}" class="danger-button wide mt">删除地址</button>`:''}</form>`;
  }
  return `${header(addressContext ? '选择收货地址' : '收货地址', addressContext ? 'checkout' : 'me')}<div class="pad">${state.addresses.map((a) => `<div class="list-row"><button class="grow a-action" data-cmd="address-pick" data-id="${e(a.id)}">${a.isDefault ? '<span class="pill">默认</span> ' : ''}${addressText(a)}</button><button class="icon-btn" aria-label="编辑地址" data-to="address/${e(a.id)}">${ic('pencil', 17)}</button></div>`).join('') || empty('map-pin', '暂无收货地址', '新增一个收货地址用于实物配送。')}${routeButton('address/new', ic('plus', 16) + ' 新增地址', 'soft wide mt')}</div>`;
}
const orderAfters = (id) => state.aftersales.filter((a) => a.orderId === id);
function available(o, i) {
  if(o.isSample||!['pending_ship','shipped','completed'].includes(o.status))return 0;
  const hold = orderAfters(o.id)
    .filter(activeAfter)
    .reduce(
      (s, a) =>
        s +
        (a.items || [a])
          .filter((x) => sameSku(x,i))
          .reduce((t, x) => t + x.qty, 0),
      0,
    );
  return Math.max(0, i.qty - (i.refundedQty || 0) - hold);
}
const refundValue=amount=>amount===0?'本次无需退豆':money(amount);
const afterLabel=r=>r.refundIssue?'退款核对中':r.status==='refunded'&&r.amount===0?'退货完成':afterStatus[r.status];
let showExamples=true;

const released=o=>['failed','cancelled'].includes(o.status);
function orderAction(o,detail=false){
  if(o.isSample)return '';
  const attrs=`data-id="${e(o.id)}"`;
  let action='';
  if(o.status==='confirming'&&o.fulfillment!=='platform')action=cmd('cancel-order','取消订单','line-button',attrs);
  if(o.status==='shipped'&&orderAfters(o.id).filter(activeAfter).every(canCloseOnReceipt))
    action=cmd('receive','确认收货',detail?'primary':'soft',attrs);
  return action&&detail?takebar(action):action;
}
function receiptNotice(o,afters){
  if(o.status!=='shipped'||o.isSample)return '';
  const pending=afters.filter(activeAfter);
  const due=receiptDueAt(o);
  const message=!pending.every(canCloseOnReceipt)?'退件或退款处理中，暂不能确认收货。':
    pending.length?'售后处理中。主动确认收货会关闭尚未寄回的申请。':'';
  const deadline=due?(pending.length?'自动收货已暂停。':'预计于 '+date(due)+' 自动确认收货。'):'';
  return message||deadline?`<p class="notice">${e(message+deadline)}</p>`:'';
}
function amountLabel(o){
  if(o.fulfillment==='platform'){
    if(o.status==='confirming')return '待核对';
    if(released(o))return '未扣除';
  }
  return o.status==='confirming'?'暂扣':released(o)?'已释放':'实付';
}
function orderCard(o){
  const amount=amountLabel(o);
  const latest=o.shipment?.events.at(-1);
  return `<article class="panel">
    <div class="status-row">${o.isSample?'<span class="example-label">示例</span>':''}<small class="minor">${e(date(o.createdAt))} ${o.source==='legacy'?'· 历史订单':''}</small><b class="status">${e(orderStatus[o.status])}</b></div>
    <button class="a-action" data-to="order/${e(o.id)}" aria-label="查看订单 ${e(o.id)}">${o.items.map(orderLine).join('')}</button>
    ${latest?routeButton('tracking/'+o.id,ic('truck',15)+'<span>'+e(customerText(latest.title))+'</span>'+ic('chevron-right',14),'track-summary'):''}
    <div class="order-total">${amount} <b>${money(o.total)}</b>${o.refunded?`<div class="minor">已退回 ${money(o.refunded)}</div>`:''}</div>
    <div class="actions">
      ${routeButton('order/'+o.id,'查看详情','line-button')}
      ${o.shipment?routeButton('tracking/'+o.id,'查看物流','line-button'):''}
      ${orderAction(o)}
    </div>
  </article>`;
}

function orders() {
  const filters=['全部','确认中','待发货','待收货',...(hasChannels?['充值处理中']:[]),'已完成','已退款','已取消','兑换失败'];
  const matches=o=>o.source!=='legacy'&&(orderFilter==='全部'||orderStatus[o.status]===orderFilter);
  const orders=state.orders.filter(matches);
  const examples=state.orderExamples.filter(matches);
  const rows=showExamples?[...orders,...examples]:orders;
  return `<header class="titlebar orders-titlebar">${cmd('back',ic('chevron-left',18)+'我的','orders-parent','aria-label="返回我的" data-fallback="me"')}<h1>兑换订单</h1>${routeButton('afters','我的售后 '+ic('chevron-right',15),'tiny-action')}</header>
    <div class="tabs order-tabs">${filters.map(f=>cmd('order-filter',e(f),f===orderFilter?'on':'',`data-filter="${e(f)}" aria-pressed="${f===orderFilter}"`)).join('')}</div>
    <div class="order-summary row"><span>共 ${rows.length} 条</span><label><input type="checkbox" id="show-examples" ${showExamples?'checked':''}>显示示例 (${examples.length})</label></div>
    <div class="panels">${rows.map(orderCard).join('')||empty('receipt-text','暂无此类订单','兑换记录会在这里更新。')}</div>${bar('me')}`;
}

function tracking(id){
  const o=byOrder(id);
  if(!o?.shipment)return missing();
  const {carrier,tracking:waybill,events,updatedAt}=o.shipment;
  return `${header(o.isSample?'物流详情 · 示例':'物流详情',afterOrigin()==='order'?'order/'+id:'orders')}
    <div class="heading-status">${ic('truck',28)}<div><h2>${e(carrier)}</h2><p>${e(customerText(events.at(-1)?.title))}</p></div></div>
    <section class="section">${kv('快递单号',e(waybill)+' '+cmd('copy-tracking','复制','tiny-action',`data-id="${e(id)}"`))}${kv('订单编号',e(o.id))}</section>
    <section class="section"><div class="section-head"><h2>物流轨迹</h2>${o.isSample||o.fulfillment==='platform'?'':cmd('refresh-tracking',ic('refresh-cw',15)+' 更新物流','tiny-action',`data-id="${e(id)}"`)}</div>
    <p class="sub">更新于 ${e(date(updatedAt))}</p>${historyTimeline(events)}</section>`;
}
const historyTimeline = (events = []) =>
  `<ul class="timeline">${[...events]
    .reverse()
    .map((v) => `<li>${e(customerText(v.title))}<small>${e(date(v.time))}</small></li>`)
    .join('')}</ul>`;
function orderDetail(id) {
  const o = byOrder(id);
  if (!o) return missing();
  const afters = orderAfters(id);
  const rechargeStatus = {
    partial: '部分到账，等待核实',
    success: '已全部到账',
    failed: '充值失败，已退豆',
    resolve_partial: '已按未到账部分退豆',
  };
  const deliveryStatus = rechargeStatus[o.delivery?.outcome] || orderStatus[o.status] || o.status;
  const getName = value => value==='redpacket'?'红包券码':value==='video'?'会员兑换码':'卡密';
  const codeName = getName(o.subtype);
  const rights = o.delivery?.entitlements || (o.delivery?.codes || [o.delivery?.code]).filter(Boolean).map(code=>({code,expiresAt:o.delivery.expiresAt,rulesText:o.items[0]?.rulesText,name:o.items[0]?.name}));
  return `${header(o.isSample?'订单详情 · 示例':'订单详情', o.source==='legacy'?'legacy-orders':hasMarketing&&afterOrigin()==='my-coupons'?'my-coupons':'orders')}<div class="heading-status">${ic(o.status === 'shipped' ? 'truck' : o.status === 'completed' ? 'circle-check' : 'package', 28)}<div><h2>${e(o.kind === 'recharge' ? deliveryStatus : orderStatus[o.status] || o.status)}</h2><p>${e(o.isSample ? '只读示例，不影响免疫豆余额' : o.source === 'legacy' ? '历史兑换订单' : '专家说商城兑换订单')}</p></div></div>
  ${receiptNotice(o,afters)}
  ${o.shipment?`<section class="section"><div class="section-head"><h2>物流信息</h2>${routeButton('tracking/'+id+'?from=order','查看物流 '+ic('chevron-right',14),'tiny-action')}</div><p class="sub">${e(customerText(o.shipment.events.at(-1)?.title))}</p>${kv('承运商',e(o.shipment.carrier))}${kv('运单号',e(o.shipment.tracking))}</section>`:''}
  ${o.address ? `<section class="section"><h2>收货信息</h2><div class="mt">${addressText(o.address)}</div></section>` : ''}
  ${o.kind === 'card' && o.delivery ? `<section class="section"><div class="section-head"><h2>我的${codeName} · ${rights.length} 张</h2>${cmd('card-toggle', cardVisible === id ? '收起'+codeName : '领取'+codeName, 'soft', `data-id="${e(id)}"`)}</div>${rights.map((entitlement,n)=>`<div class="code-entitlement"><b>${e(entitlement.name)} ${e(entitlement.variant)}</b><div class="list-row"><span class="code">${cardVisible===id?e(entitlement.code):'•••• •••• ••••'}</span>${cardVisible===id?cmd('card-copy','复制'+codeName,'line-button',`data-id="${e(id)}" data-index="${n}"`):''}</div>${kv('有效期',e(String(entitlement.expiresAt||o.delivery.expiresAt||'').slice(0,10)))}${entitlement.rulesText?`<p class="rule-snapshot">${e(customerText(entitlement.rulesText))}</p>`:''}</div>`).join('')}</section>` : ''}
  ${o.kind === 'recharge' ? `<section class="section"><h2>直充信息</h2>${kv('充值账号', e(mask(o.account)))}${kv('到账状态', e(deliveryStatus))}</section>` : ''}
  <section class="section"><h2>兑换商品</h2>${o.items.map((i, n) => `${orderLine(i)}${o.kind === 'physical' && available(o, i) > 0 && (o.status !== 'pending_ship' || n === 0) ? `<div class="actions">${routeButton(`apply/${id}/${n}`, o.status === 'pending_ship' ? '申请整单退款' : '申请退货', 'line-button')}</div>` : ''}`).join('')}</section>
  ${afters.length ? `<section class="section"><h2>售后服务</h2>${afters.map((a) => link(`after/${a.id}?from=order`, 'rotate-ccw', afterLabel(a), money(a.amount))).join('')}</section>` : ''}
  ${o.flashDiscount||o.couponDiscount?`<section class="section"><h2>订单优惠</h2>
    ${kv('商品原价',money(o.originalTotal))}
    ${o.flashDiscount?kv('秒杀优惠','−'+money(o.flashDiscount)):''}
    ${o.couponDiscount?kv('优惠券',e(o.couponName))+kv('券号',e(o.couponId))+kv('优惠券抵扣','−'+money(o.couponDiscount)):''}
    ${kv('优惠后合计',money(o.total))}
    ${!released(o)?'<p class="sub mt">兑换成功后，退款不返还秒杀资格或优惠券。</p>':''}
  </section>`:''}
  <section class="section"><h2>订单信息</h2>${kv('订单编号', e(o.id))}${kv('兑换时间', e(date(o.createdAt)))}${kv(amountLabel(o)+'免疫豆', money(o.total))}${kv('已退免疫豆', money(o.refunded))}</section><section class="section"><h2>订单进度</h2>${historyTimeline(o.timeline)}</section>
  ${orderAction(o,true)}`;
}
function applyAfter(id, idx) {
  const o = byOrder(id),
    i = o?.items[Number(idx)];
  if (!i) return missing();
  const whole = o.status === 'pending_ship',
    max = available(o, i);
  if (!max)
    return `${header('申请售后', `order/${id}`)}${empty('package', '暂没有可退数量', '可返回订单查看已有售后。', routeButton(`order/${id}`, '查看订单', 'soft'))}`;
  return `${header(whole ? '申请整单退款' : '申请退货', `order/${id}`)}<form id="after-apply" class="pad" data-id="${e(id)}" data-idx="${e(idx)}">${(whole ? o.items : [i]).map(orderLine).join('')}<p class="notice">${whole ? '商品尚未发货，本次将申请该订单全部商品退款。' : '审核通过后请查看退回地址并填写寄回单号。'}</p>${whole ? '' : `<label class="field">退货数量<input id="return-qty" type="number" name="qty" min="1" max="${max}" value="1" required step="1"></label>`}<label class="field">申请原因<select name="reason" required><option value="">请选择原因</option>${['不再需要', '商品与描述不符', '收到的商品存在瑕疵', '收到的商品有破损', '其他原因'].map((v) => `<option>${v}</option>`).join('')}</select></label>${kv('预计退回', `<b id="refund-estimate">${refundValue(whole ? o.total - o.refunded : refundEstimate(state,o,i,1))}</b>`)}${o.flashDiscount||o.couponDiscount?'<p class="sub">按实际支付金额退款，秒杀资格和优惠券不返还。</p>':''}<button class="primary wide mt" type="submit">提交售后申请</button></form>`;
}
function afterList() {
  return `${header('我的售后', afterOrigin() === 'me' ? 'me' : 'orders')}<div class="panels">${
    state.aftersales.filter(a=>byOrder(a.orderId)?.source!=='legacy')
      .map(
        (a) =>
          `<article class="panel"><div class="row"><span class="minor">${e(a.id)}</span><strong class="status">${e(afterLabel(a))}</strong></div>${(
            a.items || [a]
          )
            .map((i) => {
              const src = byOrder(a.orderId)?.items.find(
                (l) => sameSku(l,i),
              );
              return src ? orderLine({ ...src, qty: i.qty }) : '';
            })
            .join(
              '',
            )}<div class="actions">${routeButton(`after/${a.id}${afterOrigin() === 'me' ? '?from=me' : ''}`, '售后详情', 'line-button')}</div></article>`,
      )
      .join('') || empty('rotate-ccw', '暂无售后记录', '可从订单详情申请售后。')
  }</div>`;
}
function afterDetail(id) {
  const a = byAfter(id);
  if (!a) return missing();
  const origin = afterOrigin();
  const parent = origin === 'order' ? `order/${a.orderId}` : origin === 'me' ? 'afters?from=me' : 'afters';
  return `${header('售后详情', parent)}<div class="heading-status">${ic('rotate-ccw', 27)}<div><h2>${e(afterLabel(a))}</h2><p>${a.status==='closed'?e(a.closeReason):a.status === 'refunded' ? (a.amount===0?'退货已完成，本次无需退豆':'免疫豆已退回账户') : a.requiresReturn ? (a.amount===0?'实物退货，本次无需退豆':'实物退货退款') : '订单退款'}</p></div></div>
  <section class="section"><h2>申请信息</h2>${kv('售后编号', e(a.id))}${kv('原订单', routeButton(`order/${a.orderId}`, e(a.orderId) + ' ' + ic('chevron-right', 14), 'tiny-action'))}${kv('申请原因', e(a.reason))}${kv('申请数量', String(a.qty))}${kv('申请金额', money(a.amount))}${a.status!=='closed' && a.note ? kv('处理说明', e(customerText(a.note))) : ''}${a.tracking ? kv('寄回物流', e(a.carrier) + ' ' + e(a.tracking)) : ''}</section>
  ${a.status === 'awaiting_return' ? `<section class="section"><h2>退货寄回</h2><p class="notice">${e(customerText(a.returnAddress || '演示收件点：上海市浦东新区云桥路 18 号，商城售后组。请使用演示单号，无需实际寄件。'))}</p><form id="return-send" data-id="${e(id)}"><label class="field">快递公司<select name="carrier" required><option>顺丰速运</option><option>中通快递</option><option>圆通速递</option><option>京东物流</option><option>其他快递</option></select></label>${field('快递单号', 'tracking', '', 'placeholder="输入寄回单号" maxlength="40"')}<button class="primary wide">提交寄回物流</button></form></section>` : ''}
  <section class="section"><h2>售后进度</h2>${historyTimeline(a.timeline)}${['requested', 'awaiting_return'].includes(a.status) ? cmd('after-cancel', '撤销申请', 'line-button', `data-id="${e(a.id)}"`) : ''}</section>`;
}
function result(id) {
  const o = byOrder(id);
  if (!o) return missing();
  if(o.status==='confirming'||released(o)){
    const held=o.status==='confirming';
    const message=o.fulfillment==='platform'
      ?held?'正在核对 '+money(o.total)+' 的扣豆结果，请勿重复兑换。':orderStatus[o.status]+'，未扣除免疫豆。'
      :held?'暂扣 '+money(o.total)+'，正在核对原单。无需重复兑换。':orderStatus[o.status]+'，已释放 '+money(o.total)+'。';
    return `${header('兑换结果','orders')}<div class="result-page"><div class="result-icon">${ic(held?'clock':'rotate-ccw',31)}</div><h1>${held?'兑换确认中':orderStatus[o.status]}</h1><p>${message}<br>可用余额 ${money(state.balance)}</p>${routeButton('order/'+id,'查看订单','primary wide')}${routeButton('home','继续逛商城','line-button mt wide')}</div>`;
  }
  return `${header('兑换结果', 'orders')}<div class="result-page"><div class="result-icon">${ic('check', 31)}</div><h1>兑换成功</h1><p>已扣除 ${money(o.total)}，余额 ${money(state.balance)}。<br>${o.kind === 'physical' ? '可在订单中跟踪发货和物流进度。' : o.kind === 'card' ? '卡券已发放，可在订单详情查看。' : '充值已受理，可在订单详情查看进度。'}</p>${routeButton(`order/${id}`, '查看订单', 'primary wide')}${routeButton('home', '继续逛商城', 'line-button mt wide')}</div>`;
}
const missing = () =>
  `${header('记录详情')}${empty('search', '暂未找到记录', '请返回商城首页重新进入。', routeButton('home', '返回商城', 'soft'))}`;

const browse = new ShopBrowse({
  state:()=>state,nav,bar,header,notice,
  buy:(p,s,qty,phone)=>beginCheckout([{productId:p.id,skuId:s.id,variant:s.variant,qty}],false,phone),
  add:(p,s,qty)=>guarded(async()=>{
    const existing=state.cart.find(i=>i.skuId===s.id);
    await act('cart.set',{productId:p.id,skuId:s.id,variant:s.variant,qty:(existing?.qty||0)+qty});
    picked.add(s.id);
    if (route()[0] === 'cart') render();
    notice('已加入购物车');
  })
});
browse.render = () => render();

function render() {
  if (!state) return;
  const [view, id, n] = route();
  const views = {
    beans:beanCenter,
    'legacy-orders':()=>legacyCenter(true),
    legacy:()=>legacyCenter(hasChannels),
    home:()=>browse.home(),
    ...(hasMarketing?{
      flash:()=>header('限时秒杀')+flashPage(state),
      coupons:()=>header('领券中心',afterOrigin()||'home')+couponCenter(state),
      'my-coupons':()=>header('我的优惠券',afterOrigin()==='coupons'?'coupons':'me')+couponBook(state,ticketTab),
    }:{}),
    search:()=>browse.search(),
    categories:()=>browse.categoryPage(),
    group:()=>browse.groupPage(id),
    cart,
    checkout,
    orders,
    afters: afterList,
    me,
    wallet,
    addresses: () => addresses(),
    address: () => addresses(id),
    order: () => orderDetail(id),
    tracking: () => tracking(id),
    product: () => browse.product(id),
    apply: () => applyAfter(id, n),
    after: () => afterDetail(id),
    result: () => result(id),
  };
  const tabsOffset=app.querySelector('.order-tabs')?.scrollLeft;
  if(guest()&&['wallet','orders','order','result','afters','apply','after','addresses','address','tracking','my-coupons','coupons'].includes(view)){
    app.innerHTML=header('我的账户','beans')+identityAction();
    return;
  }
  app.innerHTML = Object.hasOwn(views,view)?views[view]():missing();
  if (view==='orders') {
    const tabs=app.querySelector('.order-tabs');
    if(tabsOffset!=null) tabs.scrollLeft=tabsOffset;
    const selected=tabs.querySelector('.on');
    if(selected && (selected.offsetLeft<tabs.scrollLeft || selected.offsetLeft+selected.offsetWidth>tabs.scrollLeft+tabs.clientWidth))
      tabs.scrollLeft=selected.offsetLeft-(tabs.clientWidth-selected.offsetWidth)/2;
  }
}
function update(next) {
  if (!next?.products) return;
  const identityChanged=state&&state.identity!==next.identity;
  state = next;
  if (!initializedPicks) {
    picked = new Set(next.cart.map((i) => lineKey(i)));
    initializedPicks = true;
  }
  if(identityChanged){
    browse.navigationChanged();
    cardVisible='';
    render();
    return;
  }
  // Keep a partially entered address or return waybill intact when another device updates an order.
  if (['address', 'apply'].includes(route()[0]) && app.querySelector('form')) return;
  if (
    route()[0] === 'after' &&
    app.querySelector('#return-send') &&
    byAfter(route()[1])?.status === 'awaiting_return'
  )
    return;
  if (route()[0] === 'search' && document.activeElement?.name === 'keyword') return;
  if (route()[0] === 'checkout' && document.activeElement?.name === 'account') return;
  if(document.activeElement?.id==='topup-account')return;
  render();
  if(browse.modal.open&&browse.sheet==='sku')browse.showSkuSheet(true);
}
let previousRoute = route().join('/');
const scrollPositions = new Map();
if(hasMarketing)window.setInterval(updateClocks,1000);
window.addEventListener('hashchange', () => {
  scrollPositions.set(previousRoute, window.scrollY);
  const [v] = route();
  if (v !== 'order') cardVisible = '';
  if (v === 'apply' && previousRoute !== route().join('/')) afterIntent = uid();
  browse.navigationChanged();
  if (v === 'addresses' && !previousRoute.startsWith('address') && previousRoute !== 'checkout')
    addressContext = '';
  if (v === 'orders' && previousRoute !== 'me' && !previousRoute.startsWith('order/') && !previousRoute.startsWith('tracking/')) orderFilter='全部';
  previousRoute = route().join('/');
  render();
  window.scrollTo(
    0,
    ['home','search','categories','group','cart','orders','me'].includes(v) ? scrollPositions.get(previousRoute) || 0 : 0,
  );
});
function ask(title, detail, action, destructive=false) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'confirm-dialog';
    dlg.innerHTML = `<h2>${e(title)}</h2><p class="sub mt">${e(detail)}</p><div class="actions"><button class="line-button" data-answer="0">返回</button><button class="${destructive?'danger-button':'primary'}" data-answer="1">${e(action)}</button></div>`;
    document.body.append(dlg);
    dlg.showModal();
    const finish = (v) => {
      dlg.close();
      dlg.remove();
      resolve(v);
    };
    dlg.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-answer]');
      if (btn) finish(btn.dataset.answer === '1');
    });
    dlg.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      finish(false);
    });
  });
}
async function guarded(work) {
  if (busy) return;
  busy = true;
  try {
    await work();
  } catch (err) {
    notice(err?.message || '操作未完成，请稍后重试');
  } finally {
    busy = false;
  }
}
app.addEventListener('change', ev => {
  if (ev.target.id !== 'show-examples') return;
  showExamples=ev.target.checked;
  render();
  document.getElementById('show-examples').focus({preventScroll:true});
});
app.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-to],[data-cmd],[data-browse]');
  if (!el || el.disabled) return;
  if(el.dataset.browse){browse.click(el);return;}
  if (el.dataset.to) {
    if(el.dataset.to==='orders' && route()[0]==='me') orderFilter='全部';
    nav(el.dataset.to);
    return;
  }
  const { cmd: action, id, v, step, filter } = el.dataset;
  if(!hasMarketing&&['ticket-tab','claim','choose-coupon'].includes(action))return;
  if(!hasChannels&&['card-toggle','card-copy','refresh-tracking'].includes(action))return;
  if(action==='identify'||action==='identity-mode'){
    await guarded(async()=>{
      const identity=action==='identify'?(guest()?'unverified':'verified'):id;
      await act('identity.set',{identity});
      notice(identity==='guest'?'已切换为未登录':identity==='verified'?'已通过认证':'已登录，请完成认证后兑换');
    });
    return;
  }
  if(action==='legacy-buy'&&!hasChannels){
    await guarded(async()=>{
      if(!(await ask('确认兑换体验礼？','本次从共用账户扣除 500 免疫豆，仅作用于演示账户。','确认兑换')))return;
      await act('legacy.exchange',{requestId:uid()});
      notice('已兑换，扣除 500 免疫豆');
      nav('legacy-orders');
    });
    return;
  }
  if(action==='address-delete'){
    await guarded(async()=>{
      if(!(await ask('确认删除收货地址？','已生成的订单仍使用原收货地址。','删除地址',true)))return;
      await act('address.delete',{id});
      if(draft?.addressId===id){
        draft.addressId=state.addresses.find(a=>a.isDefault)?.id||'';
        storeDraft();
      }
      notice('收货地址已删除');
      nav('addresses');
    });
    return;
  }
  if (action === 'back') {
    nav(el.dataset.fallback || 'home');
    return;
  }
  if (action === 'pick') {
    const k = el.dataset.sku || JSON.stringify([id,v]);
    picked.has(k) ? picked.delete(k) : picked.add(k);
    render();
    return;
  }
  if (action === 'checkout-cart') {
    const items = pickedItems(el.dataset.group);
    if (items.length) beginCheckout(items, true);
    return;
  }
  if (action === 'checkout-address') {
    addressContext = 'checkout';
    nav('addresses');
    return;
  }
  if (action === 'address-pick') {
    if (addressContext === 'checkout' && draft) {
      draft.addressId = id;
      storeDraft();
      addressContext = '';
      nav('checkout');
    } else nav(`address/${id}`);
    return;
  }
  if(action==='ticket-tab'){
    ticketTab=id;
    render();
    return;
  }
  if(action==='claim'){
    await guarded(async()=>{
      await act('coupon.claim',{batchId:id,requestId:uid()});
      notice('领取成功，已放入我的优惠券');
    });
    return;
  }
  if(action==='choose-coupon'&&draft){
    const {invalid,stale}=currentOffer();
    if(invalid||stale){render();return notice('报价有变，请重新确认');}
    const error=setOffer(draft,id);
    if(error)return notice(error);
    storeDraft();
    render();
    return;
  }
  if (action === 'requote') {
    for(const i of draft.items){const s=buyingSku(byId(i.productId),i);if(!s || !canBuy(s))return notice('该规格暂不可兑'); Object.assign(i,{skuId:s.id,variant:s.variant,price:s.price,quoteKey:s.quoteKey});}
    const error=setOffer(draft,draft.choice===''?'':'auto');
    if(error)return notice(error);
    storeDraft();
    render();
    notice('报价已更新，请确认');
    return;
  }

  if(action==='copy-tracking'){
    try{await navigator.clipboard.writeText(byOrder(id).shipment.tracking);notice('快递单号已复制');}
    catch{notice('可长按单号复制');}
    return;
  }
  if(action==='refresh-tracking'){
    if(byOrder(id)?.fulfillment==='platform')return notice('暂无新物流信息');
    await guarded(async()=>{
      const result=await act('channel.refresh',{orderId:id});
      notice(result.changed?'物流已更新':'暂无新物流信息');
    });
    return;
  }
  if (action === 'order-filter') {
    orderFilter = filter;
    render();
    return;
  }
  if (action === 'my-filter') {
    if (filter === '售后') nav('afters?from=me');
    else {
      orderFilter = filter;
      nav('orders');
    }
    return;
  }
  if (action === 'card-toggle') {
    cardVisible = cardVisible === id ? '' : id;
    render();
    return;
  }
  if (action === 'card-copy') {
    const delivery = byOrder(id).delivery;
    try {
      await navigator.clipboard.writeText(
        (delivery.entitlements?.map(item=>item.code) || delivery.codes || [delivery.code])[Number(el.dataset.index) || 0],
      );
      notice('兑换码已复制');
    } catch {
      notice('可长按兑换码复制');
    }
    return;
  }
  await guarded(async () => {
    if (action === 'cart-qty' || action === 'remove') {
      const item = state.cart.find((i) => sameSku(i,{productId:id,skuId:el.dataset.sku,variant:v}));
      if (!item) return;
      if (action === 'remove' && !(await ask('移除商品？', byId(id).name, '确认移除'))) return;
      const sku = buyingSku(byId(id),item);
      if (action === 'cart-qty' && !canBuy(sku)) return notice('该规格暂不可兑');
      await act('cart.set', {
        productId: id,
        variant: v,
        skuId:item.skuId,
        qty: action === 'remove' ? 0 : Math.max(sku.minQty, Math.min(sku.stock, 999, item.qty + Number(step))),
      });
      if (action === 'remove') picked.delete(el.dataset.sku || JSON.stringify([id,v]));
    } else if (action === 'submit-order') {
      if (!draft||requireIdentity()) return;
      const {stale,invalid,quote}=currentOffer();
      if(stale||invalid||quote.error){
        render();
        return notice(quote.error||'库存或报价有变，请重新确认');
      }
      const regular=hasMarketing?quote.items.filter(item=>{
        const p=byId(item.productId),offer=flashQuote(state,p,buyingSku(p,item));
        return offer?.active&&offer.reason;
      }):[];
      if(regular.length){
        const names=regular.map(i=>byId(i.productId).name+'（'+buyingSku(byId(i.productId),i).variant+'）').join('、');
        if(!(await ask('按普通价兑换？',names+' 暂不享受秒杀优惠。本单实付 '+money(quote.total)+'。','确认兑换')))return;
      }
      if (
        draft.kind === 'recharge' &&
        (!/^1\d{10}$/.test(draft.account) || !draft.accountConfirmed)
      ) {
        notice('请填写有效手机号并勾选确认');
        return;
      }
      submitting=true;
      el.disabled = true;
      el.textContent = '正在确认…';
      try {
        const created = await act('order.create', {
          requestId: draft.requestId,
          couponId: draft.couponId,
          promotionKey: draft.promotionKey,
          items: draft.items,
          addressId: draft.addressId,
          account: draft.account,
          fromCart: draft.fromCart,
        });
        draft = null;
        storeDraft();
        nav(`result/${created.id}`);
      } finally {
        submitting=false;
        if(!el.isConnected&&route()[0]==='checkout')render();
        el.disabled = false;
        el.textContent = '确认兑换';
      }
    } else if (action === 'cancel-order') {
      if (!(await ask('取消这笔兑换？','取消成功后，将释放暂扣的 '+money(byOrder(id).total)+' 和商品库存。','确认取消'))) return;
      await act('order.cancel',{orderId:id});
      notice('订单已取消，暂扣已释放');
    } else if (action === 'receive') {
      const pending=orderAfters(id).filter(activeAfter);
      if(!pending.every(canCloseOnReceipt))return notice('退件或退款处理中，暂不能确认收货');
      const message=pending.length?`确认收货会同时关闭本单 ${pending.length} 笔未寄回的售后申请，本次不退豆。若已寄回商品，请返回售后填写单号。`:'请核对包裹后确认收货。';
      if (!(await ask('确认已收到商品？',message,pending.length?'确认收货并关闭售后':'确认收货'))) return;
      await act('order.receive', { orderId: id,afterIds:pending.map(r=>r.id) });
      notice(pending.length?'已确认收货，相关售后已关闭':'已确认收货');
    } else if (action === 'after-cancel') {
      if (!(await ask('撤销售后申请？', '撤销后本次售后将结束。', '确认撤销'))) return;
      await act('after.cancel', { afterId: id });
      notice('已撤销申请');
    }
  });
});
app.addEventListener('input', (ev) => {
  const input = ev.target;
  if(input.id==='topup-account'){browse.phoneInput(input);return;}
  if (input.name === 'account' && draft) {
    draft.account = input.value.trim();
    draft.accountConfirmed = false;
    const c = document.querySelector('#confirm-account');
    if (c) c.checked = false;
    storeDraft();
  }
  if (input.id === 'confirm-account' && draft) {
    draft.accountConfirmed = input.checked;
    storeDraft();
  }
  if (input.id === 'return-qty') {
    const [, id, n] = route();
    const line = byOrder(id)?.items[Number(n)];
    const el = document.querySelector('#refund-estimate');
    if (line && el)
      el.textContent = !input.validity.valid?'请检查退货数量':refundValue(
        refundEstimate(state,byOrder(id),line,Math.max(0,Math.min(available(byOrder(id),line),Number(input.value)||0))),
      );
  }
});
app.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const form = ev.target,
    data = Object.fromEntries(new FormData(form));
  if (form.id === 'search') {
    browse.filter('search').term = (data.keyword || '').trim();
    render();
    return;
  }
  guarded(async () => {
    if (form.id === 'address-save') {
      const address = { ...data, isDefault: form.elements.isDefault.checked };
      if (form.dataset.id) address.id = form.dataset.id;
      const result = await act('address.save', { address });
      notice('收货地址已保存');
      if (addressContext === 'checkout' && draft && result?.id) {
        draft.addressId = result.id;
        storeDraft();
        addressContext = '';
        nav('checkout');
      } else nav('addresses');
    } else if (form.id === 'after-apply') {
      const o = byOrder(form.dataset.id),
        i = o.items[Number(form.dataset.idx)];
      const result = await act('after.create', {
        requestId: afterIntent || (afterIntent = uid()),
        orderId: o.id,
        productId: i.productId,
        skuId:i.skuId,
        variant: i.variant,
        qty: Number(data.qty || i.qty),
        reason: data.reason,
      });
      notice('售后申请已提交');
      nav(`after/${result.id}?from=order`);
    } else if (form.id === 'return-send') {
      await act('after.return', {
        afterId: form.dataset.id,
        carrier: data.carrier,
        tracking: data.tracking.trim(),
      });
      notice('寄回物流已提交');
    }
  });
});
connect(update).catch(() => {
  if (state) return;
  app.innerHTML = '<div class="empty"><h3>暂时无法连接商城</h3><p class="sub">请确认本地服务已启动，再刷新重试。</p><button id="retry-load" class="soft">重新加载</button></div>';
  app.querySelector('#retry-load').addEventListener('click', () => location.reload());
});
