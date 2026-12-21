import { connect, act, esc, icon } from './shared.js';
import { createCatalogAdmin } from './admin-catalog.js';

const $ = selector => document.querySelector(selector);
const fmt = value => Number(value || 0).toLocaleString('zh-CN');
const date = (value, short=false) => value ? new Date(value).toLocaleString('zh-CN', {
  ...(short ? {} : {year:'numeric'}), month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false
}).replaceAll('/','-') : '—';
const text = value => esc(String(value ?? ''));
const labels = {
  pending_ship:['待发货','amber'], shipped:['待收货','blue'],completed:['已完成','green'],
  refunded:['已退豆','gray'], processing:['待交付','amber'],requested:['待审核','amber'],
  awaiting_return:['待用户寄回','blue'],returned:['待签收退豆','amber'],approved:['待退豆','amber'],
  rejected:['已驳回','red'],cancelled:['已撤销','gray'],physical:['实物商品','gray'],
  card:['卡券','violet'],recharge:['账号直充','blue']
};
const groups = [
  ['overview','运营概览','layout-dashboard'], ['products','商品管理','package'],
  ['groups','首页分组','grid-2x2'], ['orders','兑换订单','shopping-bag'], ['aftersales','售后管理','rotate-ccw'],
  ['ledger','免疫豆明细','coins'], ['settings','定价设置','settings']
];
let state, view, focus, channelPicker=false, period=7, busy=false, toastTimer, forceFocus=false;
let filters = {q:'',status:'',category:'',source:''};
const catalogAdmin=createCatalogAdmin({state:()=>state,act,notify,refresh:paintMain});
function readRoute(){
  const [raw='overview', params=''] = location.hash.slice(1).split('?');
  const page = groups.some(([id])=>id===raw) ? raw : 'overview';
  const query = new URLSearchParams(params);
  const nextPicker=page==='products' && query.get('channel')==='maige';
  if (view !== page || channelPicker!==nextPicker || query.has('status')) filters = {q:'',status:query.get('status')||'',category:'',source:''};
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
const openAfter = a => ['requested','approved','returned'].includes(a.status);
const matches = values => values.some(v=>String(v??'').toLowerCase().includes(filters.q.trim().toLowerCase()));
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
  const rows = [
    ['累计兑换订单',fmt(state.orders.length),'笔','shopping-bag','green'],
    ['累计兑换豆数',fmt(sum(state.orders,o=>o.total)),'豆','coins','amber'],
    ['在售商品',fmt(state.products.filter(p=>p.onSale).length),'款','package','blue'],
    ['待处理售后',fmt(state.aftersales.filter(openAfter).length),'笔','rotate-ccw','violet']
  ];
  return `<div class="stats">${rows.map(([label,val,unit,glyph,color])=>`<div class="stat"><div class="stat-top"><span>${label}</span><i class="glyph ${color}">${icon(glyph,17)}</i></div><strong>${val}</strong><small>${unit}</small></div>`).join('')}</div>`;
}
function trend(){
  const dayKey=d=>[d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');
  const data=Array.from({length:period},(_,i)=>{
    const d=new Date(); d.setDate(d.getDate()-period+1+i);
    return {label:(d.getMonth()+1)+'/'+d.getDate(),count:state.orders.filter(o=>dayKey(new Date(o.createdAt))===dayKey(d)).length};
  });
  const max=Math.max(2,...data.map(d=>d.count)), mid=Math.ceil(max/2);
  return `<section class="panel trend"><div class="panel-head"><h2>兑换趋势</h2><div class="segments">${[7,14].map(n=>btn('近'+n+'天','period',n,period===n?'active':'')).join('')}</div></div>
    <div class="chart-legend"><i></i>兑换订单 <span>单位 / 笔</span></div>
    <div class="chart"><div class="y-axis"><span>${max}</span><span>${mid}</span><span>0</span></div><div class="plot">
    ${data.map(({label,count},i)=>`<div class="bar-col" title="${label} · ${count} 笔"><div class="bar-space"><i style="height:${count/max*100}%"></i></div><small>${period===7||i%2===0||i===period-1?label:''}</small></div>`).join('')}</div></div></section>`;
}
function workQueue(){
  const queues=[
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
  const cols=compact?['兑换订单','兑换商品','实扣豆数','订单状态','操作']:['兑换订单','兑换商品','兑换用户','实扣豆数','订单状态','操作'];
  return table(cols,orders.map(o=>[
    `<a class="order-id" href="${orderLink(o.id)}">${text(o.id)}</a><small class="sub">${date(o.createdAt,true)}</small>`,
    productVisual(o.items[0],o.items.length>1?'共 '+o.items.length+' 款商品':o.items[0].variant),
    ...(!compact?[`${text(o.customer)}<small class="sub">${o.source==='legacy'?'历史 H5':'专家说 H5'}</small>`]:[]),
    `<b class="num">${fmt(o.total)}</b>`,badge(o.status),
    `<a class="link" href="${orderLink(o.id)}">${o.status==='pending_ship'?'处理发货':o.status==='processing'?'处理交付':'查看详情'}</a>`]));
}
function overview(){
  return head('运营概览','商城交易、商品供应与售后进度',`<a class="secondary" href="/mail/shop.html">${icon('store',16)}查看商城</a>`)+statistics()+
    `<div class="overview-mid">${trend()}${workQueue()}</div><section class="panel"><div class="panel-head"><h2>最近兑换订单</h2><a class="link" href="#orders">全部订单 ${icon('arrow-right',14)}</a></div>${ordersTable(byLatest(state.orders).slice(0,5),true)}</section>`;
}
function toolbar(placeholder, fields=[]){
  return `<div class="toolbar"><label class="searchbox">${icon('search',16)}<input type="search" id="filterq" aria-label="搜索" placeholder="${text(placeholder)}" value="${text(filters.q)}"></label>${fields.map(([k,opts])=>`<select data-filter="${k}" aria-label="${text(opts[0][1])}">${options(opts,filters[k])}</select>`).join('')}${(filters.q||filters.status||filters.category||filters.source)?btn('清除筛选','clear','','link'):''}</div>`;
}
const labelOptions=(keys,first)=>[['',first],...keys.map(k=>[k,labels[k][0]])];
function listPanel(title,n,tbar,body){
  return `<section class="panel"><div class="panel-head"><h2>${title}<small>${fmt(n)} 条</small></h2></div>${tbar}${body}</section>`;
}
function ordersView(){
  const rows=byLatest(state.orders).filter(o=>matches([o.id,o.channelId,o.customer,...o.items.map(p=>p.name)])&&(!filters.status||o.status===filters.status)&&(!filters.source||o.source===filters.source));
  const tools=toolbar('搜索订单号、兑换人或商品',[['status',labelOptions(['pending_ship','shipped','completed','processing','refunded'],'全部订单状态')],['source',[['','全部来源'],['native','专家说 H5'],['legacy','历史 H5']]]]);
  return head('兑换订单','查看实物与虚拟订单的兑换、履约及退款进度')+listPanel('订单列表',rows.length,tools,ordersTable(rows));
}
function afterView(){
  const rows=byLatest(state.aftersales).filter(a=>matches([a.id,a.orderId,a.reason])&&(!filters.status||a.status===filters.status));
  const tools=toolbar('搜索售后单号、订单号或原因',[['status',labelOptions(['requested','awaiting_return','returned','approved','refunded','rejected','cancelled'],'全部售后状态')]]);
  return head('售后管理','审核退货申请，核对回寄物流与退豆结果')+listPanel('售后申请',rows.length,tools,table(['售后单号','关联订单','申请原因','预计退豆','售后状态','操作'],rows.map(a=>[
    `<a class="order-id" href="${afterLink(a.id)}">${text(a.id)}</a><small class="sub">${date(a.createdAt,true)}</small>`,
    `<a class="order-id" href="${orderLink(a.orderId)}">${text(a.orderId)}</a>`,text(a.reason),fmt(a.amount),badge(a.status),
    `<a href="${afterLink(a.id)}" class="link">${openAfter(a)?'处理申请':'查看详情'}</a>`])));
}
function ledgerView(){
  const rows=byLatest(state.ledger).filter(l=>matches([l.id,l.orderId,l.title])&&(!filters.status||(filters.status==='debit'?l.delta<0:l.delta>0)));
  const tools=toolbar('搜索流水号、订单号或摘要',[['status',[['','全部收支'],['credit','收入'],['debit','支出']]]]);
  return head('免疫豆明细','林晓的免疫豆账户及关联交易',`<span class="account">可用余额 <b>${fmt(state.balance)}</b> 豆</span>`)+listPanel('账户流水',rows.length,tools,table(['流水号','交易摘要','关联兑换单','变动豆数','变动后余额','记账时间'],rows.map(l=>[
    `<span class="num">${text(l.id)}</span>`,text(l.title),l.orderId?`<a class="order-id" href="${orderLink(l.orderId)}">${text(l.orderId)}</a>`:'—',
    `<b class="num ${l.delta>0?'income':''}">${l.delta>0?'+':''}${fmt(l.delta)}</b>`,fmt(l.balance),date(l.createdAt)])));
}
function paintMain(){
  if(!state)return;
  const views={overview,products:()=>catalogAdmin.renderProducts(channelPicker,filters.status),groups:catalogAdmin.renderGroups,orders:ordersView,aftersales:afterView,ledger:ledgerView,settings:catalogAdmin.renderSettings};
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
function orderContent(o){
  let content=`<div class="draw-summary">${badge(o.status)}<h2>${text(o.id)}</h2><span>${text(o.customer)} · ${date(o.createdAt)}</span></div>`;
  content+=block('兑换商品',o.items.map(p=>`<div class="lineitem">${productVisual(p,p.variant)}<div><b>${fmt(p.price)} 豆</b><small>× ${p.qty}${p.refundedQty?' · 已退 '+p.refundedQty+' 件':''}</small></div></div>`).join('')+dl([['实扣豆数',fmt(o.total)+' 豆'],['累计退豆',fmt(o.refunded)+' 豆']]));
  content+=block('履约信息',dl([['来源',o.source==='legacy'?'历史 H5 订单':'专家说 H5'],['渠道 / 单号','迈戈 · '+text(o.channelId)],['交付类型',text(labels[o.kind]?.[0]||o.kind)],
    ...(o.address?[['收件人',text(o.address.name)+' · '+text(o.address.phone)],['收货地址',text(o.address.region+' '+o.address.detail)]]:[]),
    ...(o.account?[['充值账号',text(o.account).replace(/(\d{3})\d{4}(\d{4})/,'$1****$2')]]:[]),
    ...(o.shipment?[['配送信息',text(o.shipment.carrier)+' · '+text(o.shipment.tracking)]]:[]),
    ...(o.delivery?.outcome?[['交付结果',text({partial:'部分到账，待核实',success:'已到账',failed:'交付失败',resolve_partial:'部分退豆已处理'}[o.delivery.outcome]||o.delivery.outcome)]]:[])]));
  const pending=state.aftersales.some(a=>a.orderId===o.id&&!['rejected','cancelled','refunded'].includes(a.status));
  if(o.status==='pending_ship'&&!pending)content+=block('登记发货',formOpen('order.ship',o.id)+fieldSelect('承运商','carrier',['顺丰速运','中通快递','圆通速递','京东物流','邮政 EMS'].map(c=>[c,c]),'顺丰速运')+field('物流单号','tracking','required maxlength="48" placeholder="填写本次发货的物流单号"')+'<button class="primary" type="submit">确认发货</button></form>');
  if(o.status==='pending_ship'&&pending)content+='<p class="notice">本单有进行中的售后，暂缓发货。</p>';
  if(o.status==='processing'&&!pending){
    const outcomes=o.delivery?.outcome==='partial'?[['success','已补充全部到账'],['resolve_partial','核准部分退豆']]:[['success','全部到账'],['failed','全部失败并退豆'],['partial','部分到账，待核实']];
    content+=block('更新虚拟履约',formOpen('order.deliver',o.id)+fieldSelect('交付结果','outcome',outcomes,outcomes[0][0])+`<div class="partial-fields" hidden>${field('核准退豆数','refundAmount','type="number" min="1" step="1" max="'+(o.total-1)+'"')+field('核实依据','note','maxlength="180" placeholder="填写核准未履约部分的依据"')}</div><button class="primary" type="submit">提交交付结果</button></form>`);
  }
  const afters=state.aftersales.filter(a=>a.orderId===o.id);
  if(afters.length)content+=block('关联售后',afters.map(a=>`<a class="related" href="${afterLink(a.id)}"><b>${text(a.id)}</b>${badge(a.status)}</a>`).join(''));
  return content+block('订单动态',timeline(o.timeline));
}
function afterContent(a){
  const o=orderBy(a.orderId);
  let content=`<div class="draw-summary">${badge(a.status)}<h2>${text(a.id)}</h2><span>${date(a.createdAt)}</span></div>`;
  const items=(a.items?.length?a.items:[a]).map(line=>{const p=o?.items.find(i=>i.productId===line.productId&&i.variant===line.variant);return text(p?.name||line.productId)+(line.qty?' × '+fmt(line.qty):'（按核准豆额）');}).join('<br>');
  content+=block('售后信息',dl([['订单号',`<a class="link" href="${orderLink(a.orderId)}">${text(a.orderId)}</a>`],['商品',items],['申请原因',text(a.reason)],['预计退豆',fmt(a.amount)+' 豆'],['是否寄回',a.requiresReturn?'需寄回商品':'无需寄回'],...(a.tracking?[['回寄物流',text(a.carrier)+' · '+text(a.tracking)]]:[]),...(a.note?[['处理备注',text(a.note)]]:[])]));
  if(a.status==='requested'){
    content+=block('审核操作',formOpen('after.review',a.id)+fieldSelect('审核结果','decision',[['approve','同意申请'],['reject','驳回申请']],'approve')+field('处理备注','note','maxlength="180" placeholder="驳回申请时请填写原因"')+'<button class="primary" type="submit">提交审核</button></form>');
  }
  if(['approved','returned'].includes(a.status)){
    content+=block(a.status==='returned'?'核实寄回并退豆':'办理退豆',formOpen('after.refund',a.id)+`<p class="notice">本次将退回 ${fmt(a.amount)} 免疫豆到原账户。</p>`+field('处理备注','note','maxlength="180" placeholder="可填写核准记录"')+'<button class="primary" type="submit">确认退豆</button></form>');
  }
  return content+block('售后动态',timeline(a.timeline));
}
function paintLayer(){
  let title,content,compact=false;
  if(focus&&view==='orders'){
    const o=orderBy(focus);title='兑换订单详情';content=o?orderContent(o):blank('未找到这笔兑换订单');
  } else if(focus&&view==='aftersales'){
    const a=state.aftersales.find(a=>a.id===focus);title='售后详情';content=a?afterContent(a):blank('未找到这笔售后申请');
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
  if(cmd==='clear'){filters={q:'',status:'',source:'',category:''};if(location.hash.includes('?')&&!channelPicker)location.hash='#'+view;else paintMain();}
});
$('#mobile-scrim').addEventListener('click',()=>document.body.classList.remove('nav-open'));
document.addEventListener('input',e=>{
  if(e.target.id==='filterq'){filters.q=e.target.value;const pos=e.target.selectionStart;paintMain();$('#filterq').focus();$('#filterq').setSelectionRange(pos,pos);}
});
document.addEventListener('change',e=>{
  if(e.target.dataset.filter){filters[e.target.dataset.filter]=e.target.value;paintMain();}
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
  if(type==='order.ship')args={orderId:id,carrier:data.carrier,tracking:data.tracking.trim()};
  if(type==='order.deliver')args={orderId:id,outcome:data.outcome,...(data.outcome==='resolve_partial'?{refundAmount:Number(data.refundAmount),note:data.note.trim()}:{})};
  if(type==='after.review'){type='after.'+data.decision;args={afterId:id,note:data.note.trim()};}
  if(type==='after.refund')args={afterId:id,note:data.note.trim()};
  busy=true;const submit=form.querySelector('[type=submit]');if(submit)submit.disabled=true;
  try{await act(type,args);paint();notify('已保存，商城数据已同步');}
  catch(err){notify(err.message||'操作未完成，请重试');}
  finally{busy=false;if(submit)submit.disabled=false;}
});
window.addEventListener('hashchange',()=>{forceFocus=true;readRoute();});
readRoute();
connect(s=>{state=s;paint();}).catch(err=>{if(!state)$('#main').innerHTML='<p class="loading">'+text(err.message)+'</p>';});
