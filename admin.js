import { connect, act, esc, icon } from './shared.js?v=4.0.0';
import { edition, hasChannels, hasMarketing, withEdition } from './edition.js?v=4.0.0';
import { createCatalogAdmin } from './admin-catalog.js?v=4.0.0';
import { createMarketingAdmin } from './admin-marketing.js?v=4.0.0';
import { ledgerSummary } from './ledger.js?v=4.0.0';
import { activeAfter, receiptDueAt } from './fulfillment.js?v=4.0.0';

const $ = selector => document.querySelector(selector);
const fmt = value => Number(value || 0).toLocaleString('zh-CN');
const date = (value, short=false) => value ? new Date(value).toLocaleString('zh-CN', {
  timeZone:'Asia/Shanghai',
  ...(short ? {} : {year:'numeric'}), month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false
}).replaceAll('/','-') : '—';
const text = value => esc(String(value ?? ''));
const labels = {
  confirming:['待核实','amber'],failed:['兑换失败','red'],refund_issue:['退款待核对','red'],
  pending_ship:['待发货','amber'], shipped:['待收货','blue'],completed:['已完成','green'],
  refunded:['已退豆','gray'], processing:['待交付','amber'],requested:['待审核','amber'],
  returnDone:['退货完成','gray'],returnCheck:['待验收','amber'],
  awaiting_return:['待用户寄回','blue'],returned:['待签收退豆','amber'],approved:['待退豆','amber'],
  rejected:['已驳回','red'],cancelled:['已取消','gray'],withdrawn:['已撤销','gray'],closed:['已关闭','gray'],physical:['实物商品','gray'],
  card:['卡券','violet'],recharge:['账号直充','blue']
};
const groups = [
  ['overview','运营概览','layout-dashboard'], ['products','商品管理','package'],
  ['groups','首页分组','grid-2x2'], ['orders','兑换订单','shopping-bag'], ['aftersales','售后管理','rotate-ccw'],
  ...(hasChannels?[['providers','渠道管理','network']]:[]),
  ...(hasMarketing?[['flash','秒杀活动','clock'], ['coupons','优惠券管理','ticket']]:[]),
  ['ledger','免疫豆明细','coins'], ['settings','定价设置','settings'],
  ['dictionary','基础数据字典','database'], ['logs','操作日志','history']
];
let state, view, focus, channelPicker=false, period=7, busy=false, toastTimer, forceFocus=false;
const newFilters = (status='') => ({q:'',uid:'',status,source:'',fulfillment:'',category:'',promo:'',from:'',to:''});
let filters = newFilters();
let showExamples=true;
let ticketScope='';
const catalogAdmin=createCatalogAdmin({state:()=>state,act,notify,refresh:paintMain});
const marketing=hasMarketing?createMarketingAdmin({state:()=>state,act,notify,refresh:paintMain,toolbar,head}):null;
const workspaceLink=withEdition('/mail/index.html');
const shopLink=withEdition('/mail/shop.html');
$('.crumb a').href=workspaceLink;
document.title=edition.toUpperCase()+' · '+document.title;
document.body.dataset.edition=edition;
function readRoute(){
  const [raw='overview', params=''] = location.hash.slice(1).split('?');
  const page = groups.some(([id])=>id===raw) ? raw : 'overview';
  const query = new URLSearchParams(params);
  const nextScope=page==='coupons'?query.get('records')||'':'';
  if(ticketScope!==nextScope)filters=newFilters();
  ticketScope=nextScope;
  const nextPicker=hasChannels && page==='products' && query.has('channel');
  if (view !== page || channelPicker!==nextPicker || (query.has('status') && query.get('status')!==filters.status)) filters = newFilters(query.get('status')||'');
  if(hasChannels&&['orders','aftersales'].includes(page)&&query.has('provider')){
    filters.fulfillment=state?.providers.some(row=>row.id===query.get('provider'))?query.get('provider'):'';
  }
  channelPicker=nextPicker;
  view = page;
  focus = query.get('focus');
  catalogAdmin.onRoute();
  marketing?.onRoute();
  document.body.classList.remove('nav-open');
  paint();
}
const badge = key => { const [label, color] = labels[key] || [key,'gray']; return `<span class="badge ${text(color)}"><i></i>${text(label)}</span>`; };
const btn = (label,cmd,id='',style='link',glyph='') => `<button type="button" class="${style}" data-cmd="${cmd}" data-id="${text(id)}">${glyph?icon(glyph,15):''}${text(label)}</button>`;
const options = (values,current) => values.map(([value,label])=>`<option value="${text(value)}" ${value===current?'selected':''}>${text(label)}</option>`).join('');
const link = (tab,extra='')=>'#'+tab+(extra?'?'+extra:'');
const orderLink = id=> link('orders','focus='+encodeURIComponent(id));
const afterLink = id=> link('aftersales','focus='+encodeURIComponent(id));
const sum = (rows,get)=>rows.reduce((v,r)=>v+Number(get(r)||0),0);
const byLatest = list=>[...list].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
const charged = o => !['confirming','failed','cancelled'].includes(o.status);
function afterBadge(a){
  if(a.refundIssue)return badge('refund_issue');
  if(a.amount===0&&a.status==='refunded')return badge('returnDone');
  if(a.amount===0&&['returned','approved'].includes(a.status))return badge('returnCheck');
  return badge(a.status==='cancelled'?'withdrawn':a.status);
}
function localDay(value){
  return new Date(new Date(value).getTime()+8*3600000).toISOString().slice(0,10);
}
function matchesDate(row){
  const day=localDay(row.createdAt);
  return (!filters.from || day>=filters.from) && (!filters.to || day<=filters.to);
}
const openAfter = a => ['requested','approved','returned'].includes(a.status);
const matches = values => values.some(v=>String(v??'').toLowerCase().includes(filters.q.trim().toLowerCase()));
const isPlatform = order => order?.fulfillment==='platform';
const providerName = id=>state.providers?.find(row=>row.id===id)?.name||'原渠道';
const fulfillmentName = order => isPlatform(order)?'平台自营':providerName(order?.fulfillment)+'履约';
const channels=()=>[['','全部'],['platform','自营'],...(state.providers||[]).map(row=>[row.id,row.name])];
const channelNumber=o=>o.channelId||(isPlatform(o)?'—':o.status==='confirming'?'待核实':!charged(o)?'未生成':'未记录');
const matchesFulfillment = order => !filters.fulfillment || (order && (order.fulfillment||'maige')===filters.fulfillment);
const itemKeywords = item => [item.name,item.variant,item.skuId,item.platformSpuId,item.platformSkuId,item.channelSpuId,item.channelSkuId];
const promoType = o=>o.flashDiscount?'flash':o.couponDiscount?'coupon':'plain';
const promoFields = o=>[...new Set(o.items.flatMap(i=>[i.flashName,i.flashId]).filter(Boolean)),o.couponName,o.couponId].filter(Boolean);
const promoLabel = o=>!hasMarketing?'':promoType(o)==='flash'?'秒杀':promoType(o)==='coupon'?'用券':'';
const requestedLines = a => a.items?.length?a.items:[a];
const originalItem = (order,line) => order?.items.find(item=>line.skuId && item.skuId
  ? item.skuId===line.skuId : item.productId===line.productId && item.variant===line.variant);
const blank = (message='暂无符合条件的记录')=>`<div class="blank">${icon('search',24)}<strong>${text(message)}</strong></div>`;
function notify(message){
  const el = $('#toast'); el.textContent = message; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('show'),3200);
}
function nav(){
  return `<a href="${workspaceLink}" class="brand"><span>${icon('audio-lines',26)}</span><div><b>听听专家说</b><small>${edition.toUpperCase()} · 商城运营后台</small></div></a>
  <nav>${groups.map(([id,name,glyph])=>`${id==='overview'?'<p>运营中心</p>':id==='flash'?'<p>活动管理</p>':id==='ledger'?'<p>财务与配置</p>':''}<a href="#${id}" class="${view===id?'current':''}" ${view===id?'aria-current="page"':''}>${icon(glyph,18)}<span>${name}</span>${id==='aftersales'&&state.aftersales.filter(openAfter).length?`<small>${state.aftersales.filter(openAfter).length}</small>`:''}</a>`).join('')}</nav>
  <div class="sidefoot"><a href="${workspaceLink}">${icon('arrow-up-right',17)} 返回工作台</a><a href="${shopLink}">${icon('store',17)} 打开 H5 商城</a></div>`;
}
function head(title,caption,action=''){
  return `<div class="pagehead"><div><h1>${text(title)}</h1><p>${text(caption)}</p></div>${action}</div>`;
}
function statistics(){
  const settled=state.orders.filter(charged);
  const rows = [
    ['累计兑换订单',fmt(settled.length),'笔','shopping-bag','green'],
    ['累计兑换豆数',fmt(sum(settled,o=>o.total)),'豆','coins','amber'],
    ['在售商品',fmt(state.products.filter(p=>p.onSale).length),'款','package','blue'],
    ['待处理售后',fmt(state.aftersales.filter(openAfter).length),'笔','rotate-ccw','violet']
  ];
  return `<div class="stats">${rows.map(([label,val,unit,glyph,color])=>`<div class="stat"><div class="stat-top"><span>${label}</span><i class="glyph ${color}">${icon(glyph,17)}</i></div><strong>${val}</strong><small>${unit}</small></div>`).join('')}</div>`;
}
function trend(){
  const counts=new Map();
  for(const o of state.orders.filter(charged)){
    const day=localDay(o.createdAt);
    counts.set(day,(counts.get(day)||0)+1);
  }
  const data=Array.from({length:period},(_,i)=>{
    const day=localDay(Date.now()-(period-1-i)*86400000);
    return {label:day.slice(5).split('-').map(Number).join('/'),count:counts.get(day)||0};
  });
  const max=Math.max(2,...data.map(d=>d.count)), mid=Math.ceil(max/2);
  return `<section class="panel trend"><div class="panel-head"><h2>兑换趋势</h2><div class="segments">${[7,14].map(n=>btn('近'+n+'天','period',n,period===n?'active':'')).join('')}</div></div>
    <div class="chart-legend"><i></i>兑换订单 <span>单位 / 笔</span></div>
    <div class="chart"><div class="y-axis"><span>${max}</span><span>${mid}</span><span>0</span></div><div class="plot">
    ${data.map(({label,count},i)=>`<div class="bar-col" title="${label} · ${count} 笔"><div class="bar-space"><i style="height:${count/max*100}%"></i></div><small>${period===7||i%2===0||i===period-1?label:''}</small></div>`).join('')}</div></div></section>`;
}
function workQueue(){
  const confirming=state.orders.filter(o=>o.status==='confirming').length;
  const issues=state.aftersales.filter(a=>a.refundIssue).length;
  const queues=[
    ...(confirming?[['兑换待核实','search',confirming,link('orders','status=confirming'),'amber']]:[]),
    ...(issues?[['退款待核对','receipt-text',issues,link('aftersales','status=refund_issue'),'amber']]:[]),
    ['待发货','truck',state.orders.filter(o=>o.status==='pending_ship').length,link('orders','status=pending_ship'),'green'],
    ['待审核售后','clipboard-list',state.aftersales.filter(a=>a.status==='requested').length,link('aftersales','status=requested'),'amber'],
    ...(hasChannels?[['虚拟待交付','clock',state.orders.filter(o=>o.status==='processing').length,link('orders','status=processing'),'blue']]:
      [['待签收退货','package',state.aftersales.filter(a=>a.status==='returned').length,link('aftersales','status=returned'),'blue']])
  ];
  return `<section class="panel queue"><div class="panel-head"><h2>待办事项</h2></div>${queues.map(([lab,ic,n,href,color])=>`<a href="${href}"><i class="glyph ${color}">${icon(ic,17)}</i><span>${lab}</span><b>${n}</b>${icon('chevron-right',15)}</a>`).join('')}</section>`;
}
function productVisual(p,sub){
  return `<div class="product"><img src="${text(p.image)}" alt=""><div><strong>${text(p.name)}</strong><small>${text(sub)}</small></div></div>`;
}
function table(headers,rows){
  return rows.length ? `<div class="table-scroll"><table><thead><tr>${headers.map(h=>`<th>${text(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : blank();
}
function ordersTable(orders,compact=false){
  const cols=compact?['兑换订单','兑换商品','实扣豆数','订单状态','操作']:['平台订单号',...(hasChannels?['渠道订单号']:[]),'兑换用户 UID','兑换商品','实扣豆数','订单状态','操作'];
  return table(cols,orders.map(o=>[
    `<a class="order-id" href="${orderLink(o.id)}">${text(o.id)}</a><small class="sub">${date(o.createdAt,true)}${o.isSample?'<span class="sample-mark">示例</span>':''}</small>`,
    ...(!compact&&hasChannels?[`<span class="order-id">${text(channelNumber(o))}</span><small class="sub">${text(fulfillmentName(o))}</small>`]:[]),
    ...(!compact?[text(o.uid)+(o.source==='legacy'?'<small class="sub">历史 H5</small>':'')]:[]),
    productVisual(o.items[0],o.items.length>1?'共 '+o.items.length+' 款商品':o.items[0].variant),
    charged(o)?`<b class="num">${fmt(o.total)}</b>${promoLabel(o)?`<small class="sub discount">${promoLabel(o)}省 ${fmt(o.flashDiscount||o.couponDiscount)} 豆</small>`:''}`:`<b>${o.payment==='checking'?'待核实':'0'}</b><small class="sub">${isPlatform(o)?'应付':o.status==='confirming'?'暂扣':'已释放'} ${fmt(o.total)} 豆</small>`,badge(o.status),
    `<a class="link" href="${orderLink(o.id)}">${o.isSample?'查看示例':o.status==='confirming'?'查询原单':o.status==='pending_ship'&&isPlatform(o)?'处理发货':o.shipment?'查看物流':['pending_ship','processing'].includes(o.status)?'查看履约':'查看详情'}</a>`]));
}
function overview(){
  return head('运营概览',hasChannels?'商城交易、商品供应与售后进度':'专家说 IP 周边 · 兑换、发货与售后进度',`<a class="secondary" href="${shopLink}">${icon('store',16)}查看商城</a>`)+statistics()+
    `<div class="overview-mid">${trend()}${workQueue()}</div><section class="panel"><div class="panel-head"><h2>最近兑换订单</h2><a class="link" href="#orders">全部订单 ${icon('arrow-right',14)}</a></div>${ordersTable(byLatest(state.orders).slice(0,5),true)}</section>`;
}
function providersView(){
  const records=state.providers.map(provider=>{
    const {id,name,enabled,capabilities}=provider;
    const products=state.products.filter(p=>p.providerId===id&&!p.removedAt);
    const skus=products.flatMap(p=>p.skus.filter(k=>!k.removedAt));
    const offers=state.channelOffers.filter(p=>p.providerId===id);
    const stockIssues=skus.filter(k=>k.stockShortfall>0||k.stock<k.minQty||!k.channelOnSale);
    const orders=state.orders.filter(o=>o.fulfillment===id);
    const paid=orders.filter(charged);
    const refunds=state.aftersales.filter(a=>orders.some(o=>o.id===a.orderId)&&a.status==='refunded');
    const active=products.filter(p=>p.onSale).length;
    const orderPage=link('orders','provider='+id);
    const source=link('products','origin='+id);
    const picking=link('products','channel='+id);
    const metrics=[
      ['商品池',offers.length+' 款',picking],['在售 / 在库',active+' / '+products.length+' 款',source],
      ['库存不足或停售',stockIssues.length+' 个规格',source+'&issue=stock'],
      ['待核实订单',orders.filter(o=>o.status==='confirming').length+' 笔',orderPage+'&status=confirming'],
      ...(hasMarketing?[
        ['已成交',paid.length+' 笔',orderPage],
        ['待发货',orders.filter(o=>o.status==='pending_ship').length+' 笔',orderPage+'&status=pending_ship'],
        ['待收货',orders.filter(o=>o.status==='shipped').length+' 笔',orderPage+'&status=shipped'],
        ['退款完成',refunds.length+' 笔 · '+fmt(sum(refunds,a=>a.amount))+' 豆',link('aftersales','provider='+id+'&status=refunded')]
      ]:[])
    ];
    return `<section class="panel provider">
      <div class="panel-head"><div class="provider-name"><i class="glyph ${enabled?'green':'amber'}">${icon('network',18)}</i><h2>${text(name)}</h2>
        <span class="badge ${enabled?'green':'amber'}"><i></i>${enabled?'可兑换':'已暂停'}</span>
        <small>${text(capabilities.join(' · '))}</small></div>
        <div class="provider-actions">${hasMarketing?btn(enabled?'暂停兑换':'恢复兑换','providerReview',id,enabled?'link c-remove':'link'):''}
          <a class="secondary" href="${source}">查看商品</a><a class="primary" href="${picking}">${icon('package',15)}选品</a></div>
      </div>
      <div class="provider-grid">${metrics.map(([name,amount,href])=>`<a href="${href}"><small>${text(name)} ${icon('chevron-right',12)}</small><strong>${text(amount)}</strong></a>`).join('')}</div>
    </section>`;
  });
  return head('渠道管理',hasMarketing?'各渠道独立供货，暂停兑换后仍可查询已生成订单和售后。':'渠道商品与订单履约 · 模拟接入')+records.join('');
}
function providerReview(id){
  const provider=state.providers.find(row=>row.id===id);
  if(!provider||!hasMarketing)return;
  const enabled=!provider.enabled;
  const verb=enabled?'恢复兑换':'暂停兑换';
  const count=state.products.filter(p=>p.providerId===id&&!p.removedAt).length;
  const dialog=document.createElement('dialog');
  dialog.className='catalog-dialog';
  dialog.setAttribute('aria-labelledby','provider-review');
  dialog.innerHTML=`<header><h2 id="provider-review">${text(provider.name)} · ${verb}</h2></header>
    <div class="catalog-dialog-body"><p>共 ${count} 款在库商品。${enabled?'符合销售条件且已上架的商品将恢复兑换。':'暂停后，用户无法提交该渠道的新订单。'}</p>
    <p class="c-summary">原订单继续履约，物流查询、售后和退款不受影响。</p>
    <footer><button class="secondary" autofocus>取消</button><button class="primary">确认${verb}</button></footer></div>`;
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.querySelector('.secondary').onclick=()=>dialog.close();
  dialog.querySelector('.primary').onclick=async e=>{
    e.currentTarget.disabled=true;
    try{await act('provider.toggle',{providerId:id,enabled});notify(provider.name+'已'+verb);}
    catch(err){notify(err.message||'操作失败，请重试');}
    finally{dialog.close();}
  };
  dialog.showModal();
}
function toolbar(placeholder, fields=[],dateLabel='',extra=''){
  const dates=dateLabel?`<div class="date-range"><span>${dateLabel}</span>
    <input type="date" aria-label="${dateLabel}起" data-filter="from" value="${text(filters.from)}" max="${text(filters.to)}">
    至<input type="date" aria-label="${dateLabel}止" data-filter="to" value="${text(filters.to)}" min="${text(filters.from)}"></div>`:'';
  return `<div class="toolbar"><label class="searchbox">${icon('search',16)}<input type="search" id="filterq" aria-label="搜索" placeholder="${text(placeholder)}" value="${text(filters.q)}"></label>
    ${fields.map(([k,opts])=>`<select data-filter="${k}" aria-label="${text(opts[0][1])}">${options(opts,filters[k])}</select>`).join('')}
    ${extra}${dates}${Object.entries(filters).some(([key,v])=>key!=='fulfillment'&&v)?btn('清除筛选','clear','','link'):''}</div>`;
}
const labelOptions=(keys,first)=>[['',first],...keys.map(k=>[k,labels[k][0]])];
function listPanel(title,n,tbar,body){
  return `<section class="panel"><div class="panel-head"><h2>${title}<small>${fmt(n)} 条</small></h2></div>${tbar}${body}</section>`;
}
function channelPanel(label,candidates,getOrder,tools,render,allowExport=false){
  const rows=candidates.filter(row=>matchesFulfillment(getOrder(row)));
  const tabs=channels().map(([key,name])=>{
    const count=key?candidates.filter(row=>getOrder(row)?.fulfillment===key).length:candidates.length;
    return `<button type="button" data-cmd="channel" data-id="${text(key)}" aria-pressed="${key===filters.fulfillment}">${text(name+label)}<span>${fmt(count)}</span></button>`;
  }).join('');
  const examples=allowExport?filteredOrders(state.orderExamples||[]).filter(matchesFulfillment):[];
  const download=allowExport?`<div class="order-tools">
    <label><input type="checkbox" id="show-examples" ${showExamples?'checked':''}>显示示例 (${examples.length})</label>
    <button type="button" class="secondary" data-cmd="export" title="仅导出实际订单" ${rows.length?'':'disabled'}>${icon('file-text',15)}导出订单</button>
  </div>`:'';
  const heading=hasChannels?`<div class="channel-tabs" role="group" aria-label="履约方">${tabs}</div>`:`<h2>${label}记录<small>${fmt(rows.length)} 条</small></h2>`;
  return `<section class="panel channel-list"><div class="channel-head">${heading}${download}</div>${tools}${render(showExamples?rows.concat(examples):rows)}</section>`;
}
function filteredOrders(orders=state.orders){
  return byLatest(orders).filter(o=>matchesDate(o)&&(!filters.status||o.status===filters.status)&&(!filters.source||o.source===filters.source)
    &&(!filters.promo||(filters.promo==='any'?promoType(o)!=='plain':promoType(o)===filters.promo))
    &&matches([o.id,o.channelId,o.uid,o.shipment?.tracking,...o.items.flatMap(itemKeywords),...promoFields(o)]));
}
function ordersView(){
  const tools=toolbar(hasMarketing?'单号、UID、商品、活动名称或券编号':'订单号、UID、商品、SKU 或运单号',[
    ...(hasMarketing?[['promo',[['','全部营销类型'],['any','参与活动'],['flash','秒杀订单'],['coupon','用券订单'],['plain','未参与活动']]]]:[]),
    ['status',labelOptions(['confirming','failed','cancelled','pending_ship','shipped','completed',...(hasChannels?['processing']:[]),'refunded'],'全部订单状态')],
    ...(hasChannels&&state.orders.some(o=>o.source==='legacy')?[['source',[['','全部下单端'],['native','专家说 H5'],['legacy','历史 H5']]]]:[])
  ],'下单日期');
  const modes=[['success','正常接单'],['timeout','超时待核实'],['failed','明确拒单']];
  const platform=!hasChannels||filters.fulfillment==='platform';
  const directModes=[['success','正常扣豆'],['timeout','超时待核实'],['failed','扣豆失败']];
  const simulator=platform?`<label class="mode-field">${icon('coins',16)} 下一笔自营扣豆模拟<select id="platform-mode">${options(directModes,state.platformMode||'success')}</select></label>`:
    `<label class="mode-field">${icon('network',16)} 下一笔渠道订单模拟<select id="channel-mode">${options(modes,state.channelMode||'success')}</select></label>`;
  return head('兑换订单','查看兑换记录、履约及退款进度',simulator)+channelPanel('订单',filteredOrders(),o=>o,tools,ordersTable,true);
}
function csvCell(value){
  // Protect spreadsheet readers from formula interpretation and long ID rounding.
  const raw=String(value??'').replace(/[\r\n]+/g,' ');
  const safe=/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]|^0\d+$|^\d{16,}$/.test(raw)?"'"+raw:raw;
  return '"'+safe.replaceAll('"','""')+'"';
}
async function exportOrders(){
  const orders=filteredOrders().filter(matchesFulfillment);
  if(!orders.length||busy)return;
  const rows=[['平台订单号',...(hasChannels?['渠道订单号','履约方']:[]),'UID','下单时间','订单状态','兑换商品与规格','数量','下单豆数','实扣豆数','累计退豆','承运商','物流单号',...(hasMarketing?['商品原价（豆）','秒杀优惠（豆）','券优惠（豆）','秒杀活动编号','活动名称','券编号','优惠券名称']:[])]];
  for(const o of orders)rows.push([o.id,...(hasChannels?[o.channelId,fulfillmentName(o)]:[]),o.uid,date(o.createdAt),labels[o.status]?.[0]||o.status,
    o.items.map(i=>i.name+' · '+i.variant+' × '+i.qty+' ('+(i.platformSkuId||i.skuId)+')').join(' / '),
    sum(o.items,i=>i.qty),o.total,charged(o)?o.total:o.payment==='checking'?'待核实':0,o.refunded,o.shipment?.carrier,o.shipment?.tracking,
    ...(hasMarketing?[o.originalTotal??o.total,o.flashDiscount||0,o.couponDiscount||0,
      ...['flashId','flashName'].map(field=>[...new Set(o.items.map(i=>i[field]).filter(Boolean))].join(' / ')),o.couponId,o.couponName]:[])]);
  const csv='\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
  const a=document.createElement('a');
  a.download='兑换订单-'+channels().find(([key])=>key===filters.fulfillment)[1]+'-'+localDay(new Date())+'.csv';
  busy=true;
  try{
    await act('order.export',{orderIds:orders.map(o=>o.id)});
    a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
    notify('已导出 '+fmt(orders.length)+' 笔订单');
  }catch(err){notify(err.message||'订单导出失败');}
  finally{busy=false;}
}
function afterView(){
  const orders=new Map(state.orders.map(o=>[o.id,o]));
  const rows=byLatest(state.aftersales).filter(a=>{
    const o=orders.get(a.orderId);
    return (!filters.status||(filters.status==='refund_issue'?a.refundIssue:a.status===filters.status))
      && matches([a.id,a.channelAfterId,a.orderId,a.uid,o?.uid,a.reason,a.refundId,a.pendingRefundId,o?.channelId,...requestedLines(a).flatMap(line=>itemKeywords(originalItem(o,line)||line))]);
  });
  const tools=toolbar('售后单号、订单号、UID、退款编号或 SKU',[['status',labelOptions(['refund_issue','requested','awaiting_return','returned','approved','refunded','rejected','cancelled','closed'],'全部售后状态').map(([key,title])=>[key,key==='cancelled'?'已撤销':title])]]);
  const render=list=>table(['平台售后单号',...(hasChannels?['渠道售后单号']:[]),'关联订单','用户 UID','申请原因','退豆数','售后状态','操作'],list.map(a=>{
    const o=orders.get(a.orderId),platform=isPlatform(o);
    return [
      `<a class="order-id" href="${afterLink(a.id)}">${text(a.id)}</a><small class="sub">${date(a.createdAt,true)}</small>`,
      ...(hasChannels?[`<span class="order-id">${text(a.channelAfterId||(platform?'—':'待同步'))}</span><small class="sub">${platform?'平台自营':text(providerName(o?.fulfillment))+'处理'}</small>`]:[]),
      `<a class="order-id" href="${orderLink(a.orderId)}">${text(a.orderId)}</a><small class="sub">${text(o?.channelId)}</small>`,
      text(a.uid||o?.uid),`<span class="after-reason">${text(a.reason)}</span>`,fmt(a.amount),afterBadge(a),
      `<a href="${afterLink(a.id)}" class="link">${platform&&openAfter(a)?'处理申请':'查看详情'}</a>`];
  }));
  return head('售后管理',hasChannels?'自营售后由平台处理，其他订单同步原履约渠道的进度':'退款审核、寄回验收与退豆进度')+channelPanel('售后',rows,a=>orders.get(a.orderId),tools,render);
}
const ledgerTypes={opening:'期初余额',hold:'兑换暂扣',debit:'兑换扣豆',release:'释放暂扣',refund:'售后退豆'};
function ledgerDates(days, today=new Date()){
  if(!days)return {from:'',to:''};
  const start=today.getTime()-(days-1)*86400000;
  return {from:localDay(start),to:localDay(today)};
}
function ledgerOverview(rows,tools){
  const {income,expense,net,debits,refunds}=ledgerSummary(rows);
  const settled=rows.filter(l=>l.kind==='debit');
  const flash=sum(settled,l=>l.flashDiscount),coupon=sum(settled,l=>l.couponDiscount);
  const presets=[[0,'全部'],[1,'今天'],[7,'近 7 天'],[30,'近 30 天']].map(([days,label])=>{
    const range=ledgerDates(days), active=range.from===filters.from && range.to===filters.to;
    return `<button type="button" data-cmd="ledger-period" data-id="${days}" class="${active?'active':''}" aria-pressed="${active}">${label}</button>`;
  }).join('');
  const metrics=[
    ['平台收入',income,'兑换扣豆 '+fmt(debits)+' 笔','income'],
    ['平台支出',expense,'售后退豆 '+fmt(refunds)+' 笔','expense'],
    ['净收入',net,'收入减去支出','net'],
    ...(hasMarketing?[['成交优惠',flash+coupon,'秒杀 '+fmt(flash)+' · 用券 '+fmt(coupon),'net']]:[])
  ];
  return `<section class="panel ledger-overview">
    <div class="panel-head"><h2>平台收支</h2><div class="segments" role="group" aria-label="记账时间范围">${presets}</div></div>
    ${tools}
    <div class="ledger-metrics" aria-live="polite">${metrics.map(([label,value,note,key])=>
      `<div><p>${label}</p><strong class="num ${key}">${fmt(value)}</strong> 豆<small>${note}</small></div>`).join('')}</div>
  </section>`;
}
function ledgerView(){
  const rows=byLatest(state.ledger).filter(l=>matchesDate(l)&&matches([l.id,l.orderId,l.title,l.uid,l.afterId,l.couponId,...(l.flashIds||[])])&&(!filters.status||l.kind===filters.status)
    &&(!filters.uid.trim()||String(l.uid)===filters.uid.trim()));
  const uidSearch=`<label class="searchbox uid-search">UID<input type="search" id="filteruid" aria-label="用户 UID" placeholder="输入完整用户 UID" value="${text(filters.uid)}"></label>`;
  const kinds=Object.entries(ledgerTypes).filter(([key])=>hasChannels||!['hold','release'].includes(key));
  const tools=toolbar(hasMarketing?'流水、订单、售后、活动或券编号':'流水号、订单号或售后单号',[['status',[['','全部交易类型'],...kinds]]],'记账日期',uidSearch);
  const signed=n=>`<b class="num ${n>0?'income':''}">${n>0?'+':''}${fmt(n)}</b>`;
  const uid=state.ledger[0]?.uid;
  const balance=`<span class="account">UID ${text(uid)} · 可用 <b>${fmt(state.balance)}</b> 豆${hasChannels?` · 暂扣 <b>${fmt(state.held)}</b> 豆`:''}</span>`;
  return head('免疫豆明细',hasChannels?'按筛选结果统计平台收支，期初余额、暂扣和释放不计入收支':'按筛选结果统计 IP 周边商城实扣和退豆，期初余额不计入收支',uid&&!state.ledger.some(l=>l.uid!==uid)&&(!filters.uid||filters.uid.trim()===String(uid))?balance:'')+
    ledgerOverview(rows,tools)+
    listPanel('用户账户流水',rows.length,'',table(['流水号','用户 UID','交易类型','关联订单','交易豆数',...(hasChannels?['可用变动','可用余额','暂扣余额']:['可用余额']),'记账时间'],rows.map(l=>[
      `<span class="num">${text(l.id)}</span>`,text(l.uid),
      `<strong>${text(ledgerTypes[l.kind]||'其他')}</strong><small class="sub ledger-title">${text(l.title)}</small>`,
      (l.orderId?`<a class="order-id" href="${orderLink(l.orderId)}">${text(l.orderId)}</a>`:'—')+
      (l.afterId?`<a class="sub" href="${afterLink(l.afterId)}">${text(l.afterId)}</a>`:'')+
      (l.couponId?`<small class="sub">券 ${text(l.couponId)}</small>`:'')+
      (l.flashIds||[]).map(id=>`<small class="sub">秒杀 ${text(id)}</small>`).join(''),
      signed(l.amount),...(hasChannels?[signed(l.delta),fmt(l.balance),fmt(l.held)]:[fmt(l.balance)]),date(l.createdAt)])));
}
function logsView(){
  const logs=state.auditLog||[];
  const categories=[...new Set(logs.map(l=>l.category))];
  const rows=byLatest(logs).filter(l=>matchesDate(l)&&(!filters.category||l.category===filters.category)
    &&matches([l.id,l.actor,l.action,l.target,l.summary,...l.changes.flatMap(c=>[c.label,c.before,c.after])]));
  const tools=toolbar('操作人、对象、摘要或变更内容',[['category',[['','全部类别'],...categories.map(c=>[c,c])]]],'操作日期');
  const body=table(['操作时间','操作人','类别','操作对象','变更摘要','详情'],rows.map(l=>[
    date(l.createdAt)+(l.isSample?'<small class="sample-mark">示例</small>':''),text(l.actor),text(l.category),`<span class="log-text">${text(l.target)}</span>`,
    `<span class="log-text">${text(l.summary)}</span>`,
    `<a class="link" href="#logs?focus=${encodeURIComponent(l.id)}">查看变更</a>`
  ]));
  return head('操作日志','商城运营与履约变更记录')+listPanel('操作记录',rows.length,tools,body);
}
function logContent(l){
  const details=dl([['操作时间',date(l.createdAt)],['操作人',text(l.actor)],['类别',text(l.category)],['操作',text(l.action)],['操作对象',text(l.target)],['摘要',text(l.summary)],['记录编号',text(l.id)]]);
  const changeRows=l.changes.map(c=>`<section class="log-change"><h4>${text(c.label)}</h4>${dl([['变更前',text(c.before)||'（空）'],['变更后',text(c.after)||'（空）']])}</section>`).join('');
  return block(l.isSample?'操作信息 · 示例':'操作信息',details)+block('变更明细',changeRows||'<p class="notice">本次操作无字段变更记录。</p>');
}
function paintMain(){
  if(!state)return;
  const views={overview,providers:providersView,products:()=>catalogAdmin.renderProducts(channelPicker,filters.status),groups:catalogAdmin.renderGroups,orders:ordersView,aftersales:afterView,ledger:ledgerView,settings:catalogAdmin.renderSettings,dictionary:catalogAdmin.renderDictionary,logs:logsView};
  $('#main').innerHTML=['flash','coupons'].includes(view)?marketing.render(view,filters):views[view||'overview']();
  marketing?.refreshDetail();
}
function paint(keepCatalogFilters=false){
  if(!state)return;
  const active=document.activeElement;
  const form=keepCatalogFilters&&view==='products'&&$('.catalog-filter');
  const draft=form?new FormData(form):null;
  const focused=form&&form.contains(active)?active.name:'';
  const keepQuery=['filterq','filteruid'].includes(active?.id);
  const queryPos=keepQuery?active.selectionStart:0;
  $('#side').innerHTML=nav();
  $('#crumb').textContent=groups.find(([key])=>key===view)?.[1]||'运营概览';
  paintMain();
  if(draft){
    const fields=$('.catalog-filter')?.elements;
    for(const [name,value] of draft)if(fields?.[name])fields[name].value=value;
    if(focused&&fields?.[focused]){
      fields[focused].focus({preventScroll:true});
      if(active.type==='search')fields[focused].setSelectionRange(active.selectionStart,active.selectionEnd);
    }
  }
  if(keepQuery){const input=$('#'+active.id);input?.focus();input?.setSelectionRange(queryPos,queryPos);}
  paintLayer();
}
function timeline(events=[]){
  return `<ol class="timeline">${[...events].reverse().map(e=>`<li><b>${text(e.title)}</b><time>${date(e.time)}</time></li>`).join('')}</ol>`;
}
const dl=rows=>`<dl class="details">${rows.map(([k,v])=>`<div><dt>${text(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
const block=(label,body)=>`<section class="draw-section"><h3>${text(label)}</h3>${body}</section>`;
const field=(label,name,attrs,value='')=>`<label class="field">${text(label)}<input name="${name}" ${attrs} value="${text(value)}"></label>`;
const fieldSelect=(label,name,opts,value)=>`<label class="field">${text(label)}<select name="${name}">${options(opts,value)}</select></label>`;
const orderBy=id=>state.orders.find(o=>o.id===id);
function formOpen(action,id){return `<form class="op-form" data-action="${action}" data-id="${text(id)}">`;}
function fulfillmentRows(o){
  if(!hasChannels)return [];
  const rows=[['履约方',text(fulfillmentName(o))]];
  if(!isPlatform(o)){
    rows.push(['渠道单号',text(o.channelId||(o.status==='confirming'?'待核实':!charged(o)?'未生成':'未记录'))]);
    if(!charged(o))rows.push(['渠道回执',o.status==='confirming'?'响应超时，等待查单':o.status==='cancelled'?'撤销成功（模拟）':'明确拒单（模拟）']);
    else if(o.channelId&&o.items.some(item=>item.channelSkuId))rows.push(['渠道回执','已接单（模拟）']);
  }
  return rows;
}
function orderItem(item,request,settled=true,providerId){
  const qty=request?request.qty:item.qty;
  const quantity=qty?'× '+fmt(qty):'按核准豆额';
  const details=[];
  if(hasChannels&&item.productSource)details.push(['商品来源',item.productSource==='platform'?'平台自建':text(providerName(providerId))+'选品']);
  if(item.platformSpuId)details.push(['平台 SPU',text(item.platformSpuId)]);
  if(item.platformSkuId)details.push(['平台 SKU',text(item.platformSkuId)]);
  else if(item.skuId&&!item.channelSkuId)details.push(['规格编号',text(item.skuId)]);
  if(item.channelSpuId)details.push(['渠道 SPU',text(item.channelSpuId)]);
  if(item.channelSkuId)details.push(['渠道 SKU',text(item.channelSkuId)]);
  if(Number.isFinite(item.channelPrice))details.push(['渠道基价','¥'+item.channelPrice.toFixed(2)]);
  if(Number.isFinite(item.basePrice)&&Number.isFinite(item.rule?.value)){
    const markup=item.rule.mode==='fixed'?'+ ¥'+item.rule.value.toFixed(2):'上浮 '+fmt(item.rule.value)+'%';
    details.push(['计价基价','¥'+item.basePrice.toFixed(2)+' · '+markup]);
  }
  if(Number.isFinite(item.salePrice)){
    const ratio=Number.isFinite(item.ratio)?' · 每元 '+fmt(item.ratio)+' 豆':'';
    details.push([item.flashId||item.couponDiscount?'常规单价':settled?'成交单价':'下单报价','¥'+item.salePrice.toFixed(2)+ratio]);
  }
  if(item.flashId)details.push(['秒杀活动',text(item.flashName)+' · '+text(item.flashId)],['秒杀单价',fmt(item.price)+' 豆']);
  if(item.flashId||item.couponDiscount){
    details.push(['整行原价',fmt(item.originalPrice*item.qty)+' 豆'],[item.flashId?'整行秒杀优惠':'整行券分摊',fmt(item.flashDiscount||item.couponDiscount)+' 豆'],
      [settled?'整行实付':'整行应付',fmt(item.paid)+' 豆']);
  }
  if(request&&request.amount!=null)details.push(['本次可退',fmt(request.amount)+' 豆']);
  return `<div class="order-item"><div class="lineitem">${productVisual(item,item.variant)}<div><b>${fmt(item.price)} 豆</b>
    <small>${quantity}${!request&&item.refundedQty?' · 已退 '+fmt(item.refundedQty)+' 件':''}</small></div></div>${details.length?dl(details):''}</div>`;
}
function orderContent(o){
  const platform=isPlatform(o);
  let content=`<div class="draw-summary">${badge(o.status)}<h2>${text(o.id)}</h2><span>平台订单 · UID ${text(o.uid)} · ${date(o.createdAt)}</span></div>`;
  if(o.isSample)content+='<p class="notice">只读示例，不计入交易统计与订单导出。</p>';
  if(o.status==='confirming'&&!o.isSample){
    content+=block('按平台原单号查单',formOpen('order.resolve',o.id)+
      (platform?`<p class="notice">扣豆响应超时，待核实 ${fmt(o.total)} 豆的扣款结果。库存继续占用，查询不会重复扣豆。</p>`:
        `<p class="notice">${text(providerName(o.fulfillment))}响应超时，已暂扣 ${fmt(o.total)} 豆。查单只核实原单，不会再次下单。</p>`)+
      fieldSelect('模拟查单结果','outcome',platform?[['unknown','仍待核实，继续占用库存'],['success','已扣豆，转待发货'],['failed','扣豆失败，释放库存']]:
        [['unknown','仍待核实，保持暂扣'],['success','确认已接单，转实扣'],['failed','确认拒单，释放暂扣']],'unknown')+
      `<button type="submit" class="primary">${icon('search',16)}查询原单</button></form>`);
  }
  const amounts=charged(o)?[['实扣豆数',fmt(o.total)+' 豆'],['累计退豆',fmt(o.refunded)+' 豆']]
    :[[platform?'下单豆数':o.status==='confirming'?'暂扣豆数':'已释放豆数',fmt(o.total)+' 豆'],['实扣豆数',o.payment==='checking'?'待核实':'0 豆']];
  if(promoLabel(o)){
    amounts.unshift(['商品原价',fmt(o.originalTotal)+' 豆'],['秒杀优惠',fmt(o.flashDiscount)+' 豆'],['优惠券抵扣',fmt(o.couponDiscount)+' 豆']);
    if(o.couponId)amounts.push(['优惠券',text(o.couponName)],['券编号',text(o.couponId)]);
    amounts.push([o.couponId?'优惠券状态':'秒杀资格',charged(o)?(o.couponId?'已核销':'已消耗'):o.status==='confirming'?'已锁定':'已释放']);
  }
  if(o.stockStatus)amounts.push(['兑换库存',{held:'已暂扣',deducted:'已实扣',released:'已释放'}[o.stockStatus]]);
  content+=block('兑换商品',o.items.map(p=>orderItem(p,null,charged(o),o.fulfillment)).join('')+dl(amounts));
  content+=block('履约信息',dl([['下单端',o.source==='legacy'?'历史 H5 订单':'专家说 H5'],...fulfillmentRows(o),['交付类型',text(labels[o.kind]?.[0]||o.kind)],
    ...(o.address?[['收件人',text(o.address.name)+' · '+text(o.address.phone)],['收货地址',text(o.address.region+' '+o.address.detail)]]:[]),
    ...(o.account?[['充值账号',text(o.account).replace(/(\d{3})\d{4}(\d{4})/,'$1****$2')]]:[]),
    ...(o.delivery?.outcome?[['交付结果',text({partial:'部分到账，待核实',success:'已到账',failed:'交付失败',resolve_partial:'部分退豆已处理'}[o.delivery.outcome]||o.delivery.outcome)]]:[])]));
  const pending=state.aftersales.some(a=>a.orderId===o.id&&activeAfter(a));
  const due=receiptDueAt(o);
  if(hasChannels&&!o.isSample&&o.kind==='recharge'&&o.status==='processing'){
    const partial=o.delivery?.outcome==='partial';
    const results=[['success','已全额到账'],...(partial?[['resolve_partial','核准退回未到账部分']]:
      [['failed','充值失败，按原单全额退豆'],...(o.total>1?[['partial','部分到账，等待核实']]:[])])];
    const fields=partial?`<div data-refund-part hidden>
      ${field('核实未交付金额（豆）','refundAmount',`type="number" min="1" max="${o.total-1}" step="1" disabled`)}
      ${field('渠道核实说明','note','maxlength="180" disabled')}</div>`:'';
    content+=block('直充交付回执',formOpen('order.deliver',o.id)+
      fieldSelect('模拟渠道结果','outcome',results,'success')+fields+
      '<button type="submit" class="primary">模拟回传</button></form>');
  }
  if(due&&o.status==='shipped')content+=block('自动收货',dl([['发货满 7 天',date(due)],['当前进度',pending?'售后处理中，暂停自动收货':'到期自动确认收货']]));
  if(o.receiptMethod)content+=block('收货信息',dl([['确认方式',o.receiptMethod==='automatic'?'系统自动确认':'用户确认'],['确认时间',date(o.receivedAt)]]));
  if(o.kind==='physical'&&charged(o)){
    const shipment=o.shipment;
    const refresh=!o.isSample&&!platform&&o.channelId&&o.status!=='refunded'?btn('刷新物流','refreshShipment',o.id,'link','refresh-cw'):'';
    if(shipment){
      const transport=dl([['承运商',text(shipment.carrier)],['运单号',text(shipment.tracking)],['信息来源',platform?'平台登记':text(providerName(o.fulfillment))+'同步（模拟）'],
        ...(shipment.updatedAt?[['最近更新',date(shipment.updatedAt)]]:[])]);
      const events=shipment.events?.length?timeline(shipment.events):'<p class="notice">暂无物流轨迹</p>';
      content+=block('物流详情',transport+`<div class="tracking-title">物流轨迹${refresh}</div>`+events);
    }else if(o.status==='pending_ship'&&platform&&!pending&&!o.isSample){
      content+=block('自营发货',formOpen('order.ship',o.id)+
        field('承运商','carrier','list="carrier-options" required maxlength="40" placeholder="填写或选择承运商"')+
        '<datalist id="carrier-options">'+['顺丰速运','中通快递','圆通速递','京东物流','邮政 EMS'].map(c=>`<option value="${c}"></option>`).join('')+'</datalist>'+
        field('物流单号','tracking','required maxlength="60" placeholder="填写快递单号"')+
        '<button class="primary" type="submit">确认发货</button></form>');
    }else if(o.status==='pending_ship'){
      content+=block('物流详情',`<div class="notice tracking-wait">${pending?'本单有进行中的售后，暂缓发货。':platform?'等待平台发货':'等待'+text(providerName(o.fulfillment))+'同步物流（模拟）'}${refresh}</div>`);
    }
  }
  const afters=state.aftersales.filter(a=>a.orderId===o.id);
  if(afters.length)content+=block('关联售后',afters.map(a=>`<a class="related" href="${afterLink(a.id)}"><b>${text(a.id)}</b>${afterBadge(a)}</a>`).join(''));
  return content+block('订单动态',timeline(o.timeline));
}
function afterContent(a){
  const o=orderBy(a.orderId);
  let content=`<div class="draw-summary">${afterBadge(a)}<h2>${text(a.id)}</h2><span>UID ${text(a.uid||o?.uid)} · ${date(a.createdAt)}</span></div>`;
  const items=requestedLines(a).map(line=>{
    const item=originalItem(o,line);
    return item?orderItem(item,line,true,o.fulfillment):`<p class="notice">${text(line.productId)} · ${text(line.variant)}（原订单行未找到）</p>`;
  }).join('');
  content+=block('售后商品',items+dl([['平台订单',`<a class="link" href="${orderLink(a.orderId)}">${text(a.orderId)}</a>`],...(o?fulfillmentRows(o):[]),...(a.channelAfterId?[['渠道售后单号',text(a.channelAfterId)]]:[])]));
  content+=block('售后信息',dl([['申请原因',text(a.reason)],[a.status==='refunded'?'已退豆数':activeAfter(a)?'预计退豆':'申请豆数',fmt(a.amount)+' 豆'],['是否寄回',a.tracking?'已寄回':a.requiresReturn&&activeAfter(a)?'需寄回商品':'无需寄回'],...(a.tracking?[['回寄物流',text(a.carrier)+' · '+text(a.tracking)]]:[]),...(a.note?[['处理备注',text(a.note)]]:[])]));
  if(a.status==='closed')return content+block('关闭信息',dl([['关闭原因',text(a.closeReason)],['关闭时间',date(a.closedAt)]]))+block('售后动态',timeline(a.timeline));
  if(a.refundId)content+=block('退款回执',dl([[isPlatform(o)?'退款编号':'渠道退款编号',text(a.refundId)]]));
  if(!o)return content+'<p class="notice">关联订单缺失，暂时无法处理售后。</p>'+block('售后动态',timeline(a.timeline));
  if(!isPlatform(o)){
    content+='<p class="notice">'+text(providerName(o.fulfillment))+'处理并回传售后进度（模拟）</p>';
    if(a.refundIssue)content+=`<p class="notice refund-warning">${text(a.refundIssue)}</p>`;
  }else{
    const note=field('处理备注','note','maxlength="180" placeholder="填写处理意见，驳回时必填"',a.note||'');
    const save='<button type="submit" class="secondary" data-note formnovalidate>保存备注</button>';
    if(a.status==='requested'){
      content+=block('审核操作',formOpen('after.review',a.id)+fieldSelect('审核结果','decision',[['approve','同意申请'],['reject','驳回申请']],'approve')+
        note+`<div class="actions"><button class="primary" type="submit">提交审核</button>${save}</div></form>`);
    }else if(['approved','returned'].includes(a.status)){
      content+=block(a.amount===0?'核实寄回商品':a.status==='returned'?'核实寄回并退豆':'办理退豆',formOpen('after.refund',a.id)+
        `<p class="notice">${a.status==='returned'?'请先核实退件已签收且验收通过。':''}${a.amount?'确认后将退回 '+fmt(a.amount)+' 免疫豆到原账户。':'该商品分摊后实付为 0 豆，本次仅完成退货。'}${promoLabel(o)?'已用优惠券或秒杀资格不返还。':''}</p>${note}<div class="actions"><button class="primary" type="submit">${!a.amount?'确认完成退货':a.status==='returned'?'验收通过并退豆':'确认退豆'}</button>${save}</div></form>`);
    }else{
      content+=block('处理记录',formOpen('after.note',a.id)+note+save+'</form>');
    }
  }
  return content+block('售后动态',timeline(a.timeline));
}
function paintLayer(){
  let title,content,compact=false;
  if(focus&&view==='orders'){
    const o=orderBy(focus)||state.orderExamples?.find(row=>row.id===focus);
    title=o?.isSample?'兑换订单详情 · 示例':'兑换订单详情';content=o?orderContent(o):blank('未找到这笔兑换订单');
  } else if(focus&&view==='aftersales'){
    const a=state.aftersales.find(a=>a.id===focus);title='售后详情';content=a?afterContent(a):blank('未找到这笔售后申请');
  } else if(focus&&view==='logs'){
    const l=state.auditLog?.find(l=>l.id===focus);title='日志详情';content=l?logContent(l):blank('未找到这条操作记录');
  }
  const layer=$('#layer');document.body.classList.toggle('layer-open',Boolean(title));
  if(!title){layer.innerHTML='';delete layer.dataset.record;return;}
  const record=view+':'+focus, sameRecord=layer.dataset.record===record;
  layer.dataset.record=record;
  // Preserve in-flight text entry when another device pushes a new state.
  const prior=layer.querySelector('.op-form'), priorKey=prior&&prior.dataset.action+prior.dataset.id;
  const draft=prior?new FormData(prior):null;
  const activeName=layer.contains(document.activeElement)?document.activeElement.name:'';
  const scroll=layer.querySelector('.drawer-body')?.scrollTop||0;
  layer.innerHTML=`<div class="overlay" data-cmd="close"></div><aside class="drawer ${compact?'compact':''}" role="dialog" aria-modal="true" aria-labelledby="drawer-title"><header><h2 id="drawer-title">${text(title)}</h2><button type="button" class="ico" data-cmd="close" aria-label="关闭">${icon('x',19)}</button></header><div class="drawer-body">${content}</div></aside>`;
  const next=layer.querySelector('.op-form');
  if(next&&priorKey===next.dataset.action+next.dataset.id&&draft){
    for(const [name,value] of draft){
      const control=next.elements[name];
      if(control && (control.tagName!=='SELECT' || [...control.options].some(option=>option.value===value)))control.value=value;
    }
    toggleFormFields(next);
    if(activeName)next.elements[activeName]?.focus({preventScroll:true});
  } else if(forceFocus){layer.querySelector('[aria-label=关闭]')?.focus({preventScroll:true});}
  if(sameRecord)layer.querySelector('.drawer-body').scrollTop=scroll;
  forceFocus=false;
}
function closeLayer(){
  if(focus)location.hash=link(view,filters.status?'status='+encodeURIComponent(filters.status):'');
}
function toggleFormFields(form){
  if(!form)return;
  if(form.dataset.action==='after.review')form.elements.note.required=form.elements.decision.value==='reject';
  const part=form.querySelector('[data-refund-part]');
  if(part){
    part.hidden=form.elements.outcome.value!=='resolve_partial';
    for(const field of part.querySelectorAll('input')){
      field.disabled=part.hidden;
      field.required=!part.hidden;
    }
  }
}
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-cmd]');if(!el)return;
  const {cmd,id}=el.dataset;
  if(cmd==='period'){period=Number(id);paintMain();}
  if(cmd==='ledger-period'){Object.assign(filters,ledgerDates(Number(id)));paintMain();}
  if(cmd==='menu')document.body.classList.toggle('nav-open');
  if(cmd==='close')closeLayer();
  if(cmd==='channel'){
    filters.fulfillment=id;
    const params=new URLSearchParams(location.hash.split('?')[1]);
    if(id)params.set('provider',id);else params.delete('provider');
    history.replaceState(null,'',link(view,params.toString()));paintMain();
  }
  if(cmd==='providerReview'&&hasMarketing)providerReview(id);
  if(cmd==='export')await exportOrders();
  if(cmd==='refreshShipment'&&!busy){
    el.disabled=busy=true;
    try{
      await act('channel.refresh',{orderId:id});
      notify('已查询'+providerName(orderBy(id)?.fulfillment)+'物流（模拟）');
    }catch(err){notify(err.message||'物流查询失败');}
    finally{el.disabled=busy=false;}
  }
  if(cmd==='clear'){
    filters={...newFilters(),fulfillment:filters.fulfillment};
    if(location.hash.includes('?')&&!channelPicker&&!ticketScope)location.hash='#'+view;else paintMain();
  }
});
$('#mobile-scrim').addEventListener('click',()=>document.body.classList.remove('nav-open'));
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.id==='filterq'||el.id==='filteruid'){
    filters[el.id==='filterq'?'q':'uid']=el.value;
    const pos=el.selectionStart;
    paintMain();
    const input=$('#'+el.id);input.focus();input.setSelectionRange(pos,pos);
  }
});
document.addEventListener('change',async e=>{
  const el=e.target;
  if(el.id==='show-examples'){
    showExamples=el.checked;paintMain();$('#show-examples').focus({preventScroll:true});return;
  }
  if(el.id==='platform-mode'||(hasChannels&&el.id==='channel-mode')){
    const direct=el.id==='platform-mode';
    el.disabled=true;
    try{
      await act(direct?'platform.mode':'channel.mode',{mode:el.value});
      notify(direct?'已更新下一笔自营扣豆的模拟结果':'已更新下一笔渠道订单的模拟结果');
    }catch(err){notify(err.message);paintMain();}
    finally{el.disabled=false;}
  }
  if(el.dataset.filter){
    const key=el.dataset.filter;
    if(el.type==='date'&&!el.validity.valid){
      el.value=filters[key];notify('请选择有效日期，结束日期不能早于开始日期');return;
    }
    filters[key]=el.value;paintMain();
  }
  if(e.target.closest('.op-form'))toggleFormFields(e.target.closest('.op-form'));
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeLayer();document.body.classList.remove('nav-open');}});
document.addEventListener('submit',async e=>{
  const form=e.target; if(!form.matches('.op-form'))return; e.preventDefault(); if(busy)return;
  const data=Object.fromEntries(new FormData(form));
  let type=e.submitter?.hasAttribute('data-note')?'after.note':form.dataset.action;
  if(!type)return;
  const id=form.dataset.id;
  let args={};
  if(type==='order.resolve')args={orderId:id,outcome:data.outcome};
  if(type==='order.deliver')args={orderId:id,outcome:data.outcome,...(data.outcome==='resolve_partial'?{refundAmount:Number(data.refundAmount),note:data.note.trim()}:{})};
  if(type==='order.ship')args={orderId:id,carrier:data.carrier.trim(),tracking:data.tracking.trim()};
  if(type==='after.review'){type='after.'+data.decision;args={afterId:id,note:data.note.trim()};}
  if(type==='after.refund'||type==='after.note')args={afterId:id,note:data.note.trim()};
  busy=true;const submit=e.submitter;if(submit)submit.disabled=true;
  try{
    await act(type,args);
    if(type==='order.resolve'&&args.outcome==='unknown')notify('原单仍待核实，继续占用库存');
    else if(type==='after.note')notify('已保存处理备注');
    else notify('已保存，商城数据已同步');
  }
  catch(err){notify(err.message||'操作未完成，请重试');}
  finally{busy=false;if(submit)submit.disabled=false;}
});
window.addEventListener('hashchange',()=>{forceFocus=true;readRoute();});
readRoute();
connect(s=>{const initial=!state;state=s;if(initial)readRoute();else paint(true);}).catch(err=>{if(!state)$('#main').innerHTML='<p class="loading">'+text(err.message)+'</p>';});
