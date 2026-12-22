import { connect, act, esc, icon } from './shared.js';
import { createCatalogAdmin } from './admin-catalog.js';

const $ = selector => document.querySelector(selector);
const fmt = value => Number(value || 0).toLocaleString('zh-CN');
const date = (value, short=false) => value ? new Date(value).toLocaleString('zh-CN', {
  ...(short ? {} : {year:'numeric'}), month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false
}).replaceAll('/','-') : '—';
const text = value => esc(String(value ?? ''));
const labels = {
  confirming:['暂扣待核实','amber'],failed:['拒单已释放','red'],refund_issue:['退款待核对','red'],
  pending_ship:['待发货','amber'], shipped:['待收货','blue'],completed:['已完成','green'],
  refunded:['已退豆','gray'], processing:['待交付','amber'],requested:['待审核','amber'],
  awaiting_return:['待用户寄回','blue'],returned:['待签收退豆','amber'],approved:['待退豆','amber'],
  rejected:['已驳回','red'],cancelled:['已撤销','gray'],physical:['实物商品','gray'],
  card:['卡券','violet'],recharge:['账号直充','blue']
};
const groups = [
  ['overview','运营概览','layout-dashboard'], ['products','商品管理','package'],
  ['groups','首页分组','grid-2x2'], ['orders','兑换订单','shopping-bag'], ['aftersales','售后管理','rotate-ccw'],
  ['ledger','免疫豆明细','coins'], ['settings','定价设置','settings'],
  ['dictionary','基础数据字典','database'], ['logs','操作日志','history']
];
let state, view, focus, channelPicker=false, period=7, busy=false, toastTimer, forceFocus=false;
const newFilters = (status='') => ({q:'',status,source:'',fulfillment:'',category:'',from:'',to:''});
let filters = newFilters();
const catalogAdmin=createCatalogAdmin({state:()=>state,act,notify,refresh:paintMain});
function readRoute(){
  const [raw='overview', params=''] = location.hash.slice(1).split('?');
  const page = groups.some(([id])=>id===raw) ? raw : 'overview';
  const query = new URLSearchParams(params);
  const nextPicker=page==='products' && query.get('channel')==='maige';
  if (view !== page || channelPicker!==nextPicker || (query.has('status') && query.get('status')!==filters.status)) filters = newFilters(query.get('status')||'');
  channelPicker=nextPicker;
  view = page;
  focus = query.get('focus');
  catalogAdmin.onRoute();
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
const charged = o => !['confirming','failed'].includes(o.status);
function localDay(value){
  const d=new Date(value);
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function matchesDate(row){
  const day=localDay(row.createdAt);
  return (!filters.from || day>=filters.from) && (!filters.to || day<=filters.to);
}
const openAfter = a => ['requested','approved','returned'].includes(a.status);
const matches = values => values.some(v=>String(v??'').toLowerCase().includes(filters.q.trim().toLowerCase()));
const isPlatform = order => order?.fulfillment==='platform';
const fulfillmentName = order => isPlatform(order)?'平台自营':'迈戈履约';
const fulfillmentFilter = ['fulfillment',[['','全部履约方'],['platform','平台自营'],['maige','迈戈履约']]];
const matchesFulfillment = order => !filters.fulfillment || (order && (order.fulfillment||'maige')===filters.fulfillment);
const itemKeywords = item => [item.name,item.variant,item.skuId,item.channelSkuId];
const requestedLines = a => a.items?.length?a.items:[a];
const originalItem = (order,line) => order?.items.find(item=>line.skuId && item.skuId
  ? item.skuId===line.skuId : item.productId===line.productId && item.variant===line.variant);
const blank = (message='暂无符合条件的记录')=>`<div class="blank">${icon('search',24)}<strong>${text(message)}</strong></div>`;
function notify(message){
  const el = $('#toast'); el.textContent = message; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('show'),3200);
}
function nav(){
  return `<a href="/mail/index.html" class="brand"><span>${icon('audio-lines',26)}</span><div><b>听听专家说</b><small>商城运营后台</small></div></a>
  <nav>${groups.map(([id,name,glyph],i)=>`${i===0?'<p>运营中心</p>':i===5?'<p>财务与配置</p>':''}<a href="#${id}" class="${view===id?'current':''}" ${view===id?'aria-current="page"':''}>${icon(glyph,18)}<span>${name}</span>${id==='aftersales'&&state.aftersales.filter(openAfter).length?`<small>${state.aftersales.filter(openAfter).length}</small>`:''}</a>`).join('')}</nav>
  <div class="sidefoot"><a href="/mail/index.html">${icon('arrow-up-right',17)} 返回工作台</a><a href="/mail/shop.html">${icon('store',17)} 打开 H5 商城</a></div>`;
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
    const d=new Date(); d.setDate(d.getDate()-period+1+i);
    return {label:(d.getMonth()+1)+'/'+d.getDate(),count:counts.get(localDay(d))||0};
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
    ...(confirming?[['暂扣待核实','search',confirming,link('orders','status=confirming'),'amber']]:[]),
    ...(issues?[['退款待核对','receipt-text',issues,link('aftersales','status=refund_issue'),'amber']]:[]),
    ['待发货','truck',state.orders.filter(o=>o.status==='pending_ship').length,link('orders','status=pending_ship'),'green'],
    ['待审核售后','clipboard-list',state.aftersales.filter(a=>a.status==='requested').length,link('aftersales','status=requested'),'amber'],
    ['虚拟待交付','clock',state.orders.filter(o=>o.status==='processing').length,link('orders','status=processing'),'blue']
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
  const cols=compact?['兑换订单','兑换商品','实扣豆数','订单状态','操作']:['平台订单','兑换商品','兑换用户','履约方 / 渠道单号','实扣豆数','订单状态','操作'];
  return table(cols,orders.map(o=>[
    `<a class="order-id" href="${orderLink(o.id)}">${text(o.id)}</a><small class="sub">${date(o.createdAt,true)}</small>`,
    productVisual(o.items[0],o.items.length>1?'共 '+o.items.length+' 款商品':o.items[0].variant),
    ...(!compact?[`${text(o.customer)}<small class="sub">${o.source==='legacy'?'历史 H5':'专家说 H5'}</small>`,
      fulfillmentName(o)+(o.channelId?`<small class="sub">${text(o.channelId)}</small>`:'')]:[]),
    charged(o)?`<b class="num">${fmt(o.total)}</b>`:`<b>0</b><small class="sub">${o.status==='confirming'?'暂扣':'已释放'} ${fmt(o.total)} 豆</small>`,badge(o.status),
    `<a class="link" href="${orderLink(o.id)}">${o.status==='confirming'?'查询原单':o.status==='pending_ship'&&isPlatform(o)?'处理发货':['pending_ship','processing'].includes(o.status)?'查看履约':'查看详情'}</a>`]));
}
function overview(){
  return head('运营概览','商城交易、商品供应与售后进度',`<a class="secondary" href="/mail/shop.html">${icon('store',16)}查看商城</a>`)+statistics()+
    `<div class="overview-mid">${trend()}${workQueue()}</div><section class="panel"><div class="panel-head"><h2>最近兑换订单</h2><a class="link" href="#orders">全部订单 ${icon('arrow-right',14)}</a></div>${ordersTable(byLatest(state.orders).slice(0,5),true)}</section>`;
}
function toolbar(placeholder, fields=[],dateLabel=''){
  const dates=dateLabel?`<div class="date-range"><span>${dateLabel}</span>
    <input type="date" aria-label="${dateLabel}起" data-filter="from" value="${text(filters.from)}" max="${text(filters.to)}">
    至<input type="date" aria-label="${dateLabel}止" data-filter="to" value="${text(filters.to)}" min="${text(filters.from)}"></div>`:'';
  return `<div class="toolbar"><label class="searchbox">${icon('search',16)}<input type="search" id="filterq" aria-label="搜索" placeholder="${text(placeholder)}" value="${text(filters.q)}"></label>
    ${fields.map(([k,opts])=>`<select data-filter="${k}" aria-label="${text(opts[0][1])}">${options(opts,filters[k])}</select>`).join('')}
    ${dates}${Object.values(filters).some(Boolean)?btn('清除筛选','clear','','link'):''}</div>`;
}
const labelOptions=(keys,first)=>[['',first],...keys.map(k=>[k,labels[k][0]])];
function listPanel(title,n,tbar,body){
  return `<section class="panel"><div class="panel-head"><h2>${title}<small>${fmt(n)} 条</small></h2></div>${tbar}${body}</section>`;
}
function ordersView(){
  const rows=byLatest(state.orders).filter(o=>matchesDate(o)&&matchesFulfillment(o)&&(!filters.status||o.status===filters.status)&&(!filters.source||o.source===filters.source)
    &&matches([o.id,o.channelId,o.customer,...o.items.flatMap(itemKeywords)]));
  const tools=toolbar('订单号、渠道单号、用户或 SKU',[
    ['status',labelOptions(['confirming','failed','pending_ship','shipped','completed','processing','refunded'],'全部订单状态')],
    fulfillmentFilter,['source',[['','全部下单端'],['native','专家说 H5'],['legacy','历史 H5']]]
  ],'下单日期');
  const modes=[['success','正常接单'],['timeout','超时待核实'],['failed','明确拒单']];
  const simulator=`<label class="mode-field">${icon('network',16)} 下一笔迈戈订单模拟<select id="channel-mode">${options(modes,state.channelMode||'success')}</select></label>`;
  return head('兑换订单','查看实物与虚拟订单的兑换、履约及退款进度',simulator)+listPanel('订单列表',rows.length,tools,ordersTable(rows));
}
function afterView(){
  const orders=new Map(state.orders.map(o=>[o.id,o]));
  const rows=byLatest(state.aftersales).filter(a=>{
    const o=orders.get(a.orderId);
    return matchesFulfillment(o)&&(!filters.status||(filters.status==='refund_issue'?a.refundIssue:a.status===filters.status))
      &&matches([a.id,a.orderId,a.reason,a.refundId,a.pendingRefundId,o?.channelId,...requestedLines(a).flatMap(line=>itemKeywords(originalItem(o,line)||line))]);
  });
  const tools=toolbar('售后单号、订单号、退款编号或 SKU',[['status',labelOptions(['refund_issue','requested','awaiting_return','returned','approved','refunded','rejected','cancelled'],'全部售后状态')],fulfillmentFilter]);
  return head('售后管理','审核退货申请，核对回寄物流与退豆结果')+listPanel('售后申请',rows.length,tools,table(['售后单号','关联订单','申请原因','预计退豆','售后状态','操作'],rows.map(a=>[
    `<a class="order-id" href="${afterLink(a.id)}">${text(a.id)}</a><small class="sub">${date(a.createdAt,true)}</small>`,
    `<a class="order-id" href="${orderLink(a.orderId)}">${text(a.orderId)}</a><small class="sub">${orders.has(a.orderId)?fulfillmentName(orders.get(a.orderId)):''}</small>`,text(a.reason),fmt(a.amount),badge(a.refundIssue?'refund_issue':a.status),
    `<a href="${afterLink(a.id)}" class="link">${openAfter(a)?'处理申请':'查看详情'}</a>`])));
}
function ledgerView(){
  const rows=byLatest(state.ledger).filter(l=>matches([l.id,l.orderId,l.title])&&(!filters.status||({debit:l.delta<0,credit:l.delta>0,unchanged:l.delta===0})[filters.status]));
  const tools=toolbar('搜索流水号、订单号或摘要',[['status',[['','全部变动'],['credit','可用增加'],['debit','可用减少'],['unchanged','可用不变']]]]);
  return head('免疫豆明细','林晓的免疫豆账户及关联交易',`<span class="account">可用余额 <b>${fmt(state.balance)}</b> 豆 · 暂扣 <b>${fmt(state.held)}</b> 豆</span>`)+listPanel('账户流水',rows.length,tools,table(['流水号','交易摘要','关联兑换单','可用变动','可用余额','暂扣余额','记账时间'],rows.map(l=>[
    `<span class="num">${text(l.id)}</span>`,text(l.title),l.orderId?`<a class="order-id" href="${orderLink(l.orderId)}">${text(l.orderId)}</a>`:'—',
    `<b class="num ${l.delta>0?'income':''}">${l.delta>0?'+':''}${fmt(l.delta)}</b>`,fmt(l.balance),fmt(l.held),date(l.createdAt)])));
}
function logsView(){
  const logs=state.auditLog||[];
  const categories=[...new Set(logs.map(l=>l.category))];
  const rows=byLatest(logs).filter(l=>matchesDate(l)&&(!filters.category||l.category===filters.category)
    &&matches([l.id,l.actor,l.action,l.target,l.summary,...l.changes.flatMap(c=>[c.label,c.before,c.after])]));
  const tools=toolbar('操作人、对象、摘要或变更内容',[['category',[['','全部类别'],...categories.map(c=>[c,c])]]],'操作日期');
  const body=table(['操作时间','操作人','类别','操作对象','变更摘要','详情'],rows.map(l=>[
    date(l.createdAt),text(l.actor),text(l.category),`<span class="log-text">${text(l.target)}</span>`,
    `<span class="log-text">${text(l.summary)}</span>`,
    `<a class="link" href="#logs?focus=${encodeURIComponent(l.id)}">查看变更</a>`
  ]));
  return head('操作日志','商城运营与履约变更记录')+listPanel('操作记录',rows.length,tools,body);
}
function logContent(l){
  const details=dl([['操作时间',date(l.createdAt)],['操作人',text(l.actor)],['类别',text(l.category)],['操作',text(l.action)],['操作对象',text(l.target)],['摘要',text(l.summary)],['记录编号',text(l.id)]]);
  const changeRows=l.changes.map(c=>`<section class="log-change"><h4>${text(c.label)}</h4>${dl([['变更前',text(c.before)||'（空）'],['变更后',text(c.after)||'（空）']])}</section>`).join('');
  return block('操作信息',details)+block('变更明细',changeRows||'<p class="notice">本次操作无字段变更记录。</p>');
}
function paintMain(){
  if(!state)return;
  const views={overview,products:()=>catalogAdmin.renderProducts(channelPicker,filters.status),groups:catalogAdmin.renderGroups,orders:ordersView,aftersales:afterView,ledger:ledgerView,settings:catalogAdmin.renderSettings,dictionary:catalogAdmin.renderDictionary,logs:logsView};
  $('#main').innerHTML=views[view||'overview']();
}
function paint(){
  if(!state)return;
  const active=document.activeElement;
  const keepQuery=active?.id==='filterq';
  const queryPos=keepQuery?active.selectionStart:0;
  $('#side').innerHTML=nav();
  $('#crumb').textContent=groups.find(([key])=>key===view)?.[1]||'运营概览';
  paintMain();
  if(keepQuery){const input=$('#filterq');input?.focus();input?.setSelectionRange(queryPos,queryPos);}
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
  const rows=[['履约方',fulfillmentName(o)]];
  if(!isPlatform(o)){
    rows.push(['渠道单号',text(o.channelId||(o.status==='confirming'?'待核实':o.status==='failed'?'未生成':'未记录'))]);
    if(!charged(o))rows.push(['渠道回执',o.status==='confirming'?'响应超时，等待查单':'明确拒单（模拟）']);
    else if(o.channelId&&o.items.some(item=>item.channelSkuId))rows.push(['渠道回执','已接单（模拟）']);
  }
  return rows;
}
function orderItem(item,request,settled=true){
  const qty=request?request.qty:item.qty;
  const quantity=qty?'× '+fmt(qty):'按核准豆额';
  const details=[];
  if(item.productSource)details.push(['商品来源',item.productSource==='platform'?'平台自建':'迈戈选品']);
  if(item.skuId)details.push(['商城 SKU',text(item.skuId)]);
  if(item.channelSkuId)details.push(['渠道 SKU',text(item.channelSkuId)]);
  if(Number.isFinite(item.channelPrice))details.push(['渠道基价','¥'+item.channelPrice.toFixed(2)]);
  if(Number.isFinite(item.basePrice)&&Number.isFinite(item.rule?.value)){
    const markup=item.rule.mode==='fixed'?'+ ¥'+item.rule.value.toFixed(2):'上浮 '+fmt(item.rule.value)+'%';
    details.push(['计价基价','¥'+item.basePrice.toFixed(2)+' · '+markup]);
  }
  if(Number.isFinite(item.salePrice)){
    const ratio=Number.isFinite(item.ratio)?' · 每元 '+fmt(item.ratio)+' 豆':'';
    details.push([settled?'成交单价':'下单报价','¥'+item.salePrice.toFixed(2)+ratio]);
  }
  return `<div class="order-item"><div class="lineitem">${productVisual(item,item.variant)}<div><b>${fmt(item.price)} 豆</b>
    <small>${quantity}${!request&&item.refundedQty?' · 已退 '+fmt(item.refundedQty)+' 件':''}</small></div></div>${details.length?dl(details):''}</div>`;
}
function orderContent(o){
  const platform=isPlatform(o);
  let content=`<div class="draw-summary">${badge(o.status)}<h2>${text(o.id)}</h2><span>平台订单 · ${text(o.customer)} · ${date(o.createdAt)}</span></div>`;
  if(o.status==='confirming'){
    content+=block('按平台原单号查单',formOpen('order.resolve',o.id)+
      `<p class="notice">迈戈响应超时，已暂扣 ${fmt(o.total)} 豆。查单只核实原单，不会再次下单。</p>`+
      fieldSelect('模拟查单结果','outcome',[['unknown','仍待核实，保持暂扣'],['success','确认已接单，转实扣'],['failed','确认拒单，释放暂扣']],'unknown')+
      `<button type="submit" class="primary">${icon('search',16)}查询原单</button></form>`);
  }
  const amounts=charged(o)?[['实扣豆数',fmt(o.total)+' 豆'],['累计退豆',fmt(o.refunded)+' 豆']]
    :[[o.status==='confirming'?'暂扣豆数':'已释放豆数',fmt(o.total)+' 豆'],['实扣豆数','0 豆']];
  content+=block('兑换商品',o.items.map(p=>orderItem(p,null,charged(o))).join('')+dl(amounts));
  content+=block('履约信息',dl([['下单端',o.source==='legacy'?'历史 H5 订单':'专家说 H5'],...fulfillmentRows(o),['交付类型',text(labels[o.kind]?.[0]||o.kind)],
    ...(o.address?[['收件人',text(o.address.name)+' · '+text(o.address.phone)],['收货地址',text(o.address.region+' '+o.address.detail)]]:[]),
    ...(o.account?[['充值账号',text(o.account).replace(/(\d{3})\d{4}(\d{4})/,'$1****$2')]]:[]),
    ...(o.shipment?[['配送信息',text(o.shipment.carrier)+' · '+text(o.shipment.tracking)]]:[]),
    ...(o.delivery?.outcome?[['交付结果',text({partial:'部分到账，待核实',success:'已到账',failed:'交付失败',resolve_partial:'部分退豆已处理'}[o.delivery.outcome]||o.delivery.outcome)]]:[])]));
  const pending=state.aftersales.some(a=>a.orderId===o.id&&!['rejected','cancelled','refunded'].includes(a.status));
  if(o.status==='pending_ship'&&!pending)content+=block(platform?'自营发货':'模拟迈戈发货回传',
    formOpen(platform?'order.ship':'order.channelShip',o.id)+fieldSelect('承运商','carrier',['顺丰速运','中通快递','圆通速递','京东物流','邮政 EMS'].map(c=>[c,c]),'顺丰速运')+
    field('物流单号','tracking','required maxlength="48" placeholder="填写本次发货的物流单号"')+
    `<button class="primary" type="submit">${platform?'确认发货':'模拟回传物流'}</button></form>`);
  if(o.status==='pending_ship'&&pending)content+='<p class="notice">本单有进行中的售后，暂缓发货。</p>';
  if(o.status==='processing'&&!pending){
    const outcomes=o.delivery?.outcome==='partial'?[['success','已补充全部到账'],['resolve_partial','核准部分退豆']]:[['success','全部到账'],['failed','全部失败并退豆'],['partial','部分到账，待核实']];
    content+=block('模拟迈戈充值回传',formOpen('order.deliver',o.id)+fieldSelect('交付结果','outcome',outcomes,outcomes[0][0])+`<div class="partial-fields" hidden>${field('核准退豆数','refundAmount','type="number" min="1" step="1" max="'+(o.total-1)+'"')+field('核实依据','note','maxlength="180" placeholder="填写核准未履约部分的依据"')}</div><button class="primary" type="submit">模拟回传交付结果</button></form>`);
  }
  const afters=state.aftersales.filter(a=>a.orderId===o.id);
  if(afters.length)content+=block('关联售后',afters.map(a=>`<a class="related" href="${afterLink(a.id)}"><b>${text(a.id)}</b>${badge(a.status)}</a>`).join(''));
  return content+block('订单动态',timeline(o.timeline));
}
function afterContent(a){
  const o=orderBy(a.orderId);
  let content=`<div class="draw-summary">${badge(a.status)}<h2>${text(a.id)}</h2><span>${date(a.createdAt)}</span></div>`;
  const items=requestedLines(a).map(line=>{
    const item=originalItem(o,line);
    return item?orderItem(item,line):`<p class="notice">${text(line.productId)} · ${text(line.variant)}（原订单行未找到）</p>`;
  }).join('');
  content+=block('售后商品',items+dl([['平台订单',`<a class="link" href="${orderLink(a.orderId)}">${text(a.orderId)}</a>`],...(o?fulfillmentRows(o):[])]));
  content+=block('售后信息',dl([['申请原因',text(a.reason)],[a.status==='refunded'?'已退豆数':'预计退豆',fmt(a.amount)+' 豆'],['是否寄回',a.requiresReturn?'需寄回商品':'无需寄回'],...(a.tracking?[['回寄物流',text(a.carrier)+' · '+text(a.tracking)]]:[]),...(a.note?[['处理备注',text(a.note)]]:[])]));
  if(a.refundId)content+=block('退款回执',dl([['渠道退款编号',text(a.refundId)]]));
  if(!o)return content+'<p class="notice">关联订单缺失，暂时无法处理售后。</p>'+block('售后动态',timeline(a.timeline));
  if(a.status==='requested'){
    content+=block('审核操作',formOpen('after.review',a.id)+fieldSelect('审核结果','decision',[['approve','同意申请'],['reject','驳回申请']],'approve')+field('处理备注','note','maxlength="180" placeholder="驳回申请时请填写原因"')+'<button class="primary" type="submit">提交审核</button></form>');
  }
  if(['approved','returned'].includes(a.status)){
    const platform=isPlatform(o);
    const title=platform?(a.status==='returned'?'核实寄回并退豆':'办理退豆'):'模拟迈戈退款回传';
    const channelFields=platform?'':field('渠道退款编号','refundId','required maxlength="80"',a.pendingRefundId||'MG-RF-'+a.id)+
      field('回传退豆数','amount','type="number" min="0" step="1" required',a.amount);
    content+=block(title,formOpen(platform?'after.refund':'after.channelRefund',a.id)+
      (a.refundIssue?`<p class="notice refund-warning" role="alert">退款待核对 · ${text(a.refundIssue)}</p>`:'')+
      `<p class="notice">${platform?'确认后':'渠道退款编号和金额核对通过后'}将退回 ${fmt(a.amount)} 免疫豆到原账户。</p>`+channelFields+
      field('处理备注','note','maxlength="180" placeholder="可填写核准记录"')+
      `<button class="primary" type="submit">${platform?'确认退豆':'模拟回传并核对退款'}</button></form>`);
  }
  return content+block('售后动态',timeline(a.timeline));
}
function paintLayer(){
  let title,content,compact=false;
  if(focus&&view==='orders'){
    const o=orderBy(focus);title='兑换订单详情';content=o?orderContent(o):blank('未找到这笔兑换订单');
  } else if(focus&&view==='aftersales'){
    const a=state.aftersales.find(a=>a.id===focus);title='售后详情';content=a?afterContent(a):blank('未找到这笔售后申请');
  } else if(focus&&view==='logs'){
    const l=state.auditLog?.find(l=>l.id===focus);title='日志详情';content=l?logContent(l):blank('未找到这条操作记录');
  }
  const layer=$('#layer');document.body.classList.toggle('layer-open',Boolean(title));
  if(!title){layer.innerHTML='';return;}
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
    layer.querySelector('.drawer-body').scrollTop=scroll;
  } else if(forceFocus){layer.querySelector('[aria-label=关闭]')?.focus({preventScroll:true});}
  forceFocus=false;
}
function closeLayer(){
  if(focus)location.hash=link(view,filters.status?'status='+encodeURIComponent(filters.status):'');
}
function toggleFormFields(form){
  if(!form)return;
  if(form.dataset.action==='order.deliver'){
    const partial=form.elements.outcome.value==='resolve_partial';
    form.querySelector('.partial-fields').hidden=!partial;
    form.elements.refundAmount.required=partial;form.elements.note.required=partial;
  }
  if(form.dataset.action==='after.review')form.elements.note.required=form.elements.decision.value==='reject';
}
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-cmd]');if(!el)return;
  const {cmd,id}=el.dataset;
  if(cmd==='period'){period=Number(id);paintMain();}
  if(cmd==='menu')document.body.classList.toggle('nav-open');
  if(cmd==='close')closeLayer();
  if(cmd==='clear'){filters=newFilters();if(location.hash.includes('?')&&!channelPicker)location.hash='#'+view;else paintMain();}
});
$('#mobile-scrim').addEventListener('click',()=>document.body.classList.remove('nav-open'));
document.addEventListener('input',e=>{
  if(e.target.id==='filterq'){filters.q=e.target.value;const pos=e.target.selectionStart;paintMain();$('#filterq').focus();$('#filterq').setSelectionRange(pos,pos);}
});
document.addEventListener('change',async e=>{
  const el=e.target;
  if(el.id==='channel-mode'){
    el.disabled=true;
    try{
      await act('channel.mode',{mode:el.value});
      notify('已更新下一笔迈戈订单的模拟结果');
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
  let type=form.dataset.action;
  if(!type)return;
  const id=form.dataset.id;
  let args={};
  if(type==='order.resolve')args={orderId:id,outcome:data.outcome};
  if(type==='order.ship'||type==='order.channelShip')args={orderId:id,carrier:data.carrier,tracking:data.tracking.trim()};
  if(type==='order.deliver')args={orderId:id,outcome:data.outcome,...(data.outcome==='resolve_partial'?{refundAmount:Number(data.refundAmount),note:data.note.trim()}:{})};
  if(type==='after.review'){type='after.'+data.decision;args={afterId:id,note:data.note.trim()};}
  if(type==='after.refund'||type==='after.channelRefund')args={afterId:id,note:data.note.trim()};
  if(type==='after.channelRefund')Object.assign(args,{refundId:data.refundId.trim(),amount:Number(data.amount)});
  busy=true;const submit=form.querySelector('[type=submit]');if(submit)submit.disabled=true;
  try{
    await act(type,args);
    const issue=type==='after.channelRefund'&&state.aftersales.find(a=>a.id===id)?.refundIssue;
    if(issue){
      notify('退款待核对，尚未退豆');
      $('.refund-warning')?.scrollIntoView({block:'nearest'});
    }else if(type==='order.resolve'&&args.outcome==='unknown')notify('原单仍待核实，暂扣保持不变');
    else notify('已保存，商城数据已同步');
  }
  catch(err){notify(err.message||'操作未完成，请重试');}
  finally{busy=false;if(submit)submit.disabled=false;}
});
window.addEventListener('hashchange',()=>{forceFocus=true;readRoute();});
readRoute();
connect(s=>{state=s;paint();}).catch(err=>{if(!state)$('#main').innerHTML='<p class="loading">'+text(err.message)+'</p>';});
