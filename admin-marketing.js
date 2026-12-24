import { esc, icon } from './shared.js?v=3.4.0';
import { readImage } from './admin-product.js?v=3.4.0';
import { flashStatus, batchStatus, ticketStatus } from './marketing.js?v=3.4.0';

const e=value=>esc(String(value??''));
const n=value=>Number(value||0).toLocaleString('zh-CN');
const beans=value=>n(value)+' 豆';
const sum=(rows,key)=>rows.reduce((total,row)=>total+Number(row[key]||0),0);
const beijing=iso=>new Date(Date.parse(iso)+8*3600000).toISOString().slice(0,16);
const date=iso=>iso?beijing(iso).replace('T',' '):'—';
const toISO=value=>new Date(value+':00+08:00').toISOString();
const days=offset=>new Date(Date.now()+offset*86400000).toISOString();
const inRange=(iso,filters)=>{
  if(!iso)return !filters.from&&!filters.to;
  const day=beijing(iso).slice(0,10);
  return (!filters.from||day>=filters.from)&&(!filters.to||day<=filters.to);
};
const pair=(title,sub)=>`<strong>${e(title)}</strong><small class="sub">${e(sub)}</small>`;
const button=(op,label,id='',style='link',glyph='')=>`<button type="button" data-mkt="${op}" data-id="${e(id)}" class="${style}">${glyph?icon(glyph,15):''}${e(label)}</button>`;
const detailsLink=id=>'#coupons?records='+encodeURIComponent(id);
const selectOptions=(values,active)=>values.map(([key,label])=>`<option value="${e(key)}" ${active===key?'selected':''}>${e(label)}</option>`).join('');
const statuses=values=>[['','全部状态'],...values.map(v=>[v,v])];
const matches=(q,...values)=>values.some(v=>String(v||'').toLowerCase().includes(q.toLowerCase().trim()));
const couponRule=b=>(b.threshold?'满 '+beans(b.threshold):'无门槛')+(b.kind==='fixed'?' 减 '+beans(b.amount):' 打 '+b.rate+' 折');
const chip=label=>{
  const tone=['进行中','领取中','已使用','可使用'].includes(label)?'green':
    ['未开始','待领取','待生效'].includes(label)?'blue':['使用中','已领完'].includes(label)?'amber':'gray';
  return `<span class="badge ${tone}"><i></i>${e(label)}</span>`;
};
function table(titles,rows){
  if(!rows.length)return '<div class="blank">'+icon('search',22)+'暂无符合条件的记录</div>';
  return `<div class="table-scroll"><table class="mk-table"><thead><tr>${titles.map(t=>'<th>'+t+'</th>').join('')}</tr></thead>
    <tbody>${rows.map(cells=>'<tr>'+cells.map((cell,i)=>`<td data-col="${titles[i]}">${cell}</td>`).join('')+'</tr>').join('')}</tbody></table></div>`;
}
function flashStats(state,a){
  const orders=state.orders.filter(o=>!['held','released'].includes(o.payment)&&o.items.some(line=>line.flashId===a.id));
  const lines=orders.flatMap(o=>o.items.filter(line=>line.flashId===a.id));
  const used=state.participations.filter(p=>p.flashId===a.id&&p.status!=='released').flatMap(p=>p.items);
  const entries=a.items.map(row=>{
    const p=state.products.find(v=>v.id===row.productId);
    const sku=p?.skus.find(v=>v.id===row.skuId);
    const occupied=sum(used.filter(u=>u.skuId===row.skuId),'qty');
    const problem=!sku||sku.removedAt||p.removedAt?'已移除':!sku.onSale?'已下架':
      sku.price<=row.price?'普通价不高于秒杀价':!sku.eligible||sku.stock<sku.minQty?'库存不足或停售':
      row.limit!=null&&row.limit-occupied<sku.minQty?'名额已用完':'';
    return {row,p,sku,problem,occupied};
  });
  const limited=a.items.filter(row=>row.limit!=null);
  return {entries,orders,count:new Set(a.items.map(r=>r.productId)).size,
    limit:limited.length?(limited.length===a.items.length?'限量 '+n(sum(limited,'limit'))+' 件':'部分限量'):'不限量',
    qty:sum(lines,'qty'),participants:new Set(orders.map(o=>o.uid)).size,paid:sum(lines,'paid'),discount:sum(lines,'flashDiscount')};
}

export function createMarketingAdmin({state,act,notify,refresh,toolbar,head}){
  const modal=document.createElement('dialog');
  modal.className='catalog-dialog mk-dialog';
  modal.setAttribute('aria-labelledby','mk-heading');
  document.body.append(modal);
  let detailId='',cover='',working=false,upload=false;
  const close=()=>{detailId='';modal.close();};
  const find=(type,id)=>state()[type].find(r=>r.id===id);
  const panel=(label,count,filters,content,extra='')=>`<section class="panel mk-panel"><div class="panel-head"><h2>${label}<small>${n(count)} 条</small></h2>${extra}</div>${filters}${content}</section>`;
  function flashPage(f){
    const filters=toolbar('活动名称、编号、商品或 SKU',[['status',statuses(['草稿','未开始','进行中','已结束'])]]);
    const rows=[];
    for(const a of state().flashes||[]){
      const status=flashStatus(a);
      if(f.status&&status!==f.status)continue;
      const stats=flashStats(state(),a),{entries}=stats;
      if(!matches(f.q,a.name,a.id,...entries.flatMap(x=>[x.p?.name,x.sku?.platformSkuId,x.row.skuId])))continue;
      const image=a.cover||entries[0]?.p?.image||'/mail/assets/merch.webp';
      const issues=entries.filter(x=>x.problem).length;
      const canEdit=['草稿','未开始'].includes(status);
      const actions=button('detail','详情',a.id)+(canEdit?button('editFlash','编辑',a.id):'')+
        button('copyFlash','复制',a.id)+(!a.published?button('publishFlash','发布',a.id):status!=='已结束'?button('end','提前结束',a.id,'link mk-alert'):'');
      rows.push([
        `<div class="mk-product"><img src="${e(image)}" alt=""><div>${pair(a.name,a.id)}</div></div>`,
        chip(status)+(issues&&status!=='已结束'?`<small class="sub mk-alert">${issues} 个规格暂停</small>`:''),
        pair(date(a.start),date(a.endedAt||a.end)),
        pair(stats.count+' 款 · '+entries.length+' 个规格',stats.limit),
        pair(n(stats.qty)+' 件',n(stats.participants)+' 人 · '+n(stats.orders.length)+' 单'),
        pair(beans(stats.paid),'优惠 '+beans(stats.discount)),
        '<div class="mk-actions">'+actions+'</div>'
      ]);
    }
    return head('秒杀活动','按规格定价，同款商品共享每人限购额度',button('newFlash','创建活动','','primary','plus'))+
      panel('活动列表',rows.length,filters,table(['活动名称','状态','起止时间（北京）','商品与限量','秒杀成交','实扣豆数','操作'],rows));
  }
  function couponPage(f){
    const query=new URLSearchParams(location.hash.split('?')[1]);
    if(query.has('records'))return ticketPage(query.get('records'),f);
    const filters=toolbar('优惠券名称或批次编号',[
      ['status',statuses(['草稿','待领取','领取中','已领完','停止领取','已结束'])],
      ['category',[['','全部券种'],['fixed','满减券'],['percent','折扣券']]]
    ]);
    const rows=[];
    for(const b of state().batches||[]){
      const tickets=state().tickets.filter(t=>t.batchId===b.id);
      const status=batchStatus(b,tickets.length);
      if(f.status&&status!==f.status||f.category&&b.kind!==f.category||!matches(f.q,b.name,b.id))continue;
      const used=tickets.filter(t=>t.status==='used');
      const expired=tickets.filter(t=>ticketStatus(t,b)==='已过期').length;
      const rate=tickets.length?Number((used.length*100/tickets.length).toFixed(1))+'%':'0%';
      const controls=!b.published?button('editBatch','编辑',b.id)+button('publishBatch','发布',b.id):
        !b.stoppedAt&&status!=='已结束'?button('add','追加',b.id)+button('stop','停止领取',b.id,'link mk-alert'):'';
      rows.push([pair(b.name,b.id),chip(status),pair(couponRule(b),b.kind==='percent'?'最高优惠 '+beans(b.cap):'全平台满减券'),
        `<div class="mk-period">领 ${date(b.claimStart)}<br>至 ${date(b.claimEnd)}</div><div class="mk-period sub">用 ${date(b.useStart)}<br>至 ${date(b.useEnd)}</div>`,
        pair(n(tickets.length)+' / '+n(b.quantity)+' 张','每人 '+n(b.perUser)+' 张'),
        pair(n(used.length)+' 张 · '+rate,'过期 '+expired+' 张'),
        beans(sum(used,'discount')),
        `<div class="mk-actions"><a href="${detailsLink(b.id)}" class="link">明细</a>${controls}</div>`]);
    }
    return head('优惠券管理','全平台通用券 · 核销率按已领取张数计算',button('newBatch','创建优惠券','','primary','plus'))+
      panel('发行批次',rows.length,filters,table(['券名称','状态','优惠规则','领取与使用时间（北京）','领取 / 发行','核销数与核销率','累计优惠','操作'],rows),
      `<a class="secondary" href="${detailsLink('all')}">${icon('list',16)}领取与核销明细</a>`);
  }
  function ticketPage(batchId,f){
    const s=state(),batch=find('batches',batchId);
    const filters=toolbar('UID、券编号、订单号或券名称',[
      ['status',statuses(['可使用','待生效','使用中','已使用','已过期'])],
      ['category',[['','按领取时间'],['used','按核销时间']]]
    ],'北京日期');
    const rows=[];
    for(const t of [...s.tickets,...(s.ticketExamples||[])]){
      const b=t.batch||find('batches',t.batchId);
      if(!b||batchId!=='all'&&batchId!==t.batchId)continue;
      const status=ticketStatus(t,b);
      if(f.status&&f.status!==status||!matches(f.q,t.uid,t.id,t.orderId,b.name,b.id)||
        !inRange(f.category==='used'?t.usedAt:t.claimedAt,f)||f.category==='used'&&!t.usedAt)continue;
      rows.push([pair(b.name,t.id)+(t.isSample?'<span class="sample-mark">示例</span>':''),e(t.uid),
        chip(status),date(t.claimedAt),date(t.usedAt),
        t.orderId?`<a class="order-id" href="#orders?focus=${encodeURIComponent(t.orderId)}">${e(t.orderId)}</a>`:'—',
        t.status==='used'?beans(t.discount):'—']);
    }
    return head('领取与核销明细',batch?batch.name+' · '+couponRule(batch):'全部批次 · 示例券不计入统计',
      '<a class="secondary" href="#coupons">'+icon('arrow-left',15)+'返回优惠券管理</a>')+
      panel('优惠券明细',rows.length,filters,table(['优惠券 / 券编号','用户 UID','状态','领取时间','核销时间','关联订单','优惠金额'],rows));
  }
  function render(view,f){
    return view==='flash'?flashPage(f):couponPage(f);
  }
  const field=(name,title,value,attrs='')=>`<label class="field">${title}<input name="${name}" value="${e(value)}" ${attrs}></label>`;
  const number=(name,title,value,min=1,extra='')=>field(name,title,value,`type="number" min="${min}" max="10000000" required ${extra}`);
  const time=(name,title,value)=>field(name,title,beijing(value),'type="datetime-local" required');
  const footer=(label,draft=false)=>`<footer>${button('close','取消','','secondary')}
    ${draft?'<button type="submit" value="draft" class="secondary">保存草稿</button>':''}
    <button class="primary" type="submit" value="publish">${label}</button></footer>`;
  function open(title,content,large=false){
    detailId='';
    modal.classList.toggle('wide',large);
    modal.innerHTML=`<header><h2 id="mk-heading">${title}</h2><button type="button" class="ico" data-mkt="close" aria-label="关闭">${icon('x',18)}</button></header>
      <div class="catalog-dialog-body">${content}<p role="alert" class="catalog-error" hidden></p></div>`;
    if(!modal.open)modal.showModal();
  }
  const error=msg=>{
    const el=modal.querySelector('[role=alert]');
    el.textContent=msg;el.hidden=!msg;
    if(msg)el.scrollIntoView({block:'nearest'});
  };
  function batchForm(b={}){
    const kind=b.kind||'fixed';
    open(b.id?'编辑优惠券':'创建优惠券',`<form data-form="coupon" data-id="${e(b.id)}" data-revision="${e(b.revision)}">
      <div class="mk-grid">
      ${field('name','优惠券名称',b.name,'placeholder="例如 新人满减券" maxlength="60" required')}
      <label class="field">优惠券类型<select name="kind">${selectOptions([['fixed','满减券'],['percent','折扣券']],kind)}</select></label>
      ${number('threshold','使用门槛（豆）',b.threshold??0,0)}
      <div data-kind="fixed">${number('amount','减免金额（豆）',b.amount)}</div>
      <div data-kind="percent">${field('rate','折扣（折）',b.rate,'type="number" min="0.1" max="9.9" step="0.1" required placeholder="8.5"')}</div>
      <div data-kind="percent">${number('cap','最高优惠（豆）',b.cap)}</div>
      </div>
      <div class="mk-grid mk-section">
      ${number('quantity','发行总量（张）',b.quantity)}
      ${number('perUser','每人限领（张）',b.perUser??1)}
      ${time('claimStart','开始领取（北京）',b.claimStart||days(0))}
      ${time('claimEnd','结束领取（北京）',b.claimEnd||days(7))}
      ${time('useStart','开始使用（北京）',b.useStart||days(0))}
      ${time('useEnd','结束使用（北京）',b.useEnd||days(14))}
      </div>
      <p class="notice">平台通用，含秒杀商品的订单不可用。发布后优惠规则和有效期将锁定。</p>
      ${footer('发布优惠券',true)}
    </form>`,true);
    toggleKind(kind);
  }
  function toggleKind(kind){
    for(const group of modal.querySelectorAll('[data-kind]')){
      group.hidden=group.dataset.kind!==kind;
      group.querySelector('input').disabled=group.hidden;
    }
  }
  function selectProduct(p,items=[]){
    const rule=items[0]||{};
    const current=modal.querySelector('[data-lines]');
    const fragment=document.createElement('section');
    fragment.dataset.product=p.id;
    fragment.className='mk-spu';
    const skus=p.skus.filter(sk=>!sk.removedAt||items.some(i=>i.skuId===sk.id));
    fragment.innerHTML=`<div class="mk-product"><img src="${e(p.image)}" alt=""><div>${pair(p.name,p.platformSpuId)}</div>
      ${button('remove','移除商品',p.id,'link mk-alert')}</div>
      <div class="mk-grid mk-shared">${number('maxOrders','每人限购次数',rule.maxOrders??1)}
        ${number('maxQty','每人累计件数',rule.maxQty??1)}</div>
      ${skus.map(sk=>{
        const item=items.find(i=>i.skuId===sk.id);
        const on=!!item||!items.length&&skus.length===1;
        const title=sk.removedAt||p.removedAt?'已移除':!sk.onSale||!sk.eligible?'暂停兑换':'';
        const code=sk.platformSkuId+(sk.channelSkuId?' · '+sk.channelSkuId:'');
        return `<div class="mk-sku" data-sku="${e(sk.id)}">
          <label class="mk-check"><input type="checkbox" name="pick" ${on?'checked':''}>
          <span>${pair(sk.variant,code)}<small class="sub">普通价 ${beans(sk.price)} · 可用 ${n(sk.stock)} 件 · ${sk.minQty} 件起兑</small>${title?`<small class="mk-alert">${title}</small>`:''}</span></label>
          ${number('price','秒杀价（豆）',item?.price,1,on?'':'disabled')}
          ${field('limit','限量（件）',item?.limit,`type="number" min="${sk.minQty}" max="10000000" placeholder="不限量" ${on?'':'disabled'}`)}
        </div>`;
      }).join('')}`;
    current.prepend(fragment);
    updatePicker();
  }
  function updatePicker(){
    const form=modal.querySelector('form');
    const options=[...form.elements.pickProduct.options];
    const picked=new Set([...modal.querySelectorAll('[data-product]')].map(el=>el.dataset.product));
    for(const opt of options)if(opt.value)opt.disabled=picked.has(opt.value);
    form.elements.pickProduct.value='';
    modal.querySelector('[data-count]').textContent=picked.size+' 款商品 · '+form.querySelectorAll('[name=pick]:checked').length+' 个规格';
  }
  function flashForm(a={},copy=false){
    const edit=a.id&&!copy;
    cover=a.cover||'';
    const options=state().products.filter(p=>!p.removedAt&&p.skus.some(sk=>!sk.removedAt))
      .map(p=>[p.id,p.name+' · '+p.platformSpuId]);
    const start=copy?days(1/24):a.start||days(0);
    const end=copy?days(1):a.end||days(1);
    open(copy?'复制活动':edit?'编辑活动':'创建秒杀活动',`<form data-form="flash" data-id="${edit?e(a.id):''}" data-revision="${edit?e(a.revision):''}">
      <div class="mk-grid">
        ${field('name','活动名称',copy?(a.name+'（副本）').slice(0,60):a.name,'maxlength="60" required')}
        <div class="mk-cover"><img alt="活动封面" ${cover?'src="'+e(cover)+'"':'hidden'}>
          <label class="secondary">${icon('plus',14)}上传封面<input name="cover" type="file" accept="image/webp,image/jpeg,image/png" hidden></label>
          ${button('defaultCover','使用商品图')}
        </div>
        ${time('start','开始时间（北京）',start)}
        ${time('end','结束时间（北京）',end)}
      </div>
      <div class="mk-picker">
        <label class="field">添加活动商品<select name="pickProduct">${selectOptions([['','请选择在库商品'],...options],'')}</select></label>
        <strong data-count>0 款商品 · 0 个规格</strong>
      </div>
      <p class="notice">同款规格共享每人限购额度。活动限量留空时以商品可用库存为准。</p>
      <div data-lines></div>
      ${footer(edit&&a.published?'保存变更':'发布活动',!(edit&&a.published))}
    </form>`,true);
    for(const id of [...new Set((a.items||[]).map(i=>i.productId))].reverse()){
      const p=find('products',id);
      if(p)selectProduct(p,a.items.filter(i=>i.productId===id));
    }
  }
  function readItems(form){
    const items=[];
    for(const group of form.querySelectorAll('[data-product]')){
      const checked=group.querySelectorAll('[name=pick]:checked');
      if(!checked.length)throw new Error('请为每款商品至少选择一个规格，或移除未参与的商品');
      for(const input of checked){
        const el=input.closest('[data-sku]');
        const limit=el.querySelector('[name=limit]').value;
        items.push({productId:group.dataset.product,skuId:el.dataset.sku,price:Number(el.querySelector('[name=price]').value),
          limit:limit?Number(limit):null,maxOrders:Number(group.querySelector('[name=maxOrders]').value),
          maxQty:Number(group.querySelector('[name=maxQty]').value)});
      }
    }
    return items;
  }
  function refreshDetail(){
    if(!detailId||!modal.open)return;
    const a=find('flashes',detailId);
    if(!a)return close();
    const stats=flashStats(state(),a);
    const rows=stats.entries.map(({row,p,sku,occupied,problem})=>[
      pair(p?.name||row.productId,sku?.variant||row.skuId),
      pair(beans(row.price),'普通价 '+beans(sku?.price)),
      pair(row.maxOrders+' 次',row.maxQty+' 件'),
      pair(n(occupied)+' / '+(row.limit==null?'不限':n(row.limit)),'可用库存 '+n(sku?.stock)),
      problem?`<span class="mk-alert">${e(problem)}</span>`:'正常'
    ]);
    modal.querySelector('[data-detail]').innerHTML=`<div class="mk-detail">
      <h2>${e(a.name)} ${chip(flashStatus(a))}</h2>
      <p>北京时间 ${date(a.start)} 至 ${date(a.end)}</p>
      ${a.endedAt?`<p>已于 ${date(a.endedAt)} 提前结束</p>`:''}
      <p>成交 ${stats.orders.length} 笔 · 实扣 ${beans(stats.paid)} · 优惠 ${beans(stats.discount)}</p>
      </div>
      ${table(['商品与规格','秒杀价','同款每人限购','占用及成交 / 限量','规格校验'],rows)}
      ${stats.orders.length?'<h3>成交订单</h3>'+stats.orders.map(o=>`<a class="related" href="#orders?focus=${encodeURIComponent(o.id)}"><span>${e(o.id)}</span><span>UID ${e(o.uid)}</span>${icon('chevron-right',15)}</a>`).join(''):''}`;
  }
  const confirms={
    end:['提前结束活动','已提交的订单保留原报价，其他订单恢复普通售价。','确认结束','flash.end'],
    stop:['停止领取','用户已领取的券仍可在有效期内使用。','确认停止','coupon.stop'],
    add:['追加发行数量','增加批次总量，每人限领数量不变。','确认追加','coupon.add'],
    publishFlash:['发布秒杀活动','开始后价格和限购规则将锁定。','确认发布','flash.save'],
    publishBatch:['发布优惠券','发布后优惠规则和有效期将锁定。','确认发布','coupon.save']
  };
  document.addEventListener('click',ev=>{
    const button=ev.target.closest('[data-mkt]');
    if(!button||working)return;
    const {mkt,id}=button.dataset;
    if(mkt==='close')return close();
    if(mkt==='newFlash')return flashForm();
    if(mkt==='newBatch')return batchForm();
    if(mkt==='editFlash'||mkt==='copyFlash')return flashForm(find('flashes',id),mkt==='copyFlash');
    if(mkt==='editBatch')return batchForm(find('batches',id));
    if(mkt==='detail'){
      open('秒杀活动详情','<section data-detail></section><footer><button type="button" data-mkt="close" class="secondary">关闭</button></footer>',true);
      detailId=id;
      return refreshDetail();
    }
    if(mkt==='remove'){
      button.closest('[data-product]').remove();
      return updatePicker();
    }
    if(mkt==='defaultCover'){
      cover='';
      modal.querySelector('.mk-cover img').hidden=true;
      return;
    }
    if(confirms[mkt]){
      const [title,notice,label,action]=confirms[mkt];
      const record=find(action.startsWith('flash.')?'flashes':'batches',id);
      open(title,`<form data-form="${mkt}" data-id="${e(id)}" data-revision="${e(record.revision)}">
        <h2>${e(record.name)}</h2><p class="notice">${notice}</p>
        ${mkt==='add'?number('quantity','追加张数（当前总量 '+n(record.quantity)+' 张）',''):''}
        ${footer(label)}</form>`);
    }
  });
  modal.addEventListener('cancel',ev=>{if(working)ev.preventDefault();});
  modal.addEventListener('change',async ev=>{
    const el=ev.target;
    if(el.name==='kind')toggleKind(el.value);
    if(el.name==='pickProduct'&&el.value)selectProduct(find('products',el.value));
    if(el.name==='pick'){
      for(const input of el.closest('[data-sku]').querySelectorAll('input[type=number]'))input.disabled=!el.checked;
      updatePicker();
    }
    if(el.name==='cover'&&el.files.length){
      try{
        upload=true;
        const image=await readImage(el.files[0],960);
        if(!el.isConnected)return;
        if(image.length>1500000)throw new Error('封面太大，请上传尺寸更小的图片');
        cover=image;
        const preview=modal.querySelector('.mk-cover img');
        preview.src=cover;preview.hidden=false;
        error('');
      }catch(err){if(el.isConnected)error(err.message);}
      finally{upload=false;el.value='';}
    }
  });
  modal.addEventListener('submit',async ev=>{
    ev.preventDefault();
    if(working)return;
    if(upload)return error('图片处理中，请稍后提交');
    const form=ev.target,{form:type,id,revision}=form.dataset;
    const data=Object.fromEntries(new FormData(form));
    const publish=ev.submitter?.value==='publish';
    const base={name:data.name,id,revision:Number(revision)};
    working=true;
    try{
      if(type==='flash'){
        await act('flash.save',{flash:{...base,start:toISO(data.start),end:toISO(data.end),cover,items:readItems(form)},publish});
      }else if(type==='coupon'){
        const batch={...base,kind:data.kind};
        for(const key of ['threshold','amount','rate','cap','quantity','perUser'])if(key in data)batch[key]=Number(data[key]);
        for(const key of ['claimStart','claimEnd','useStart','useEnd'])batch[key]=toISO(data[key]);
        await act('coupon.save',{batch,publish});
      }else{
        const action=confirms[type][3];
        const args={id};
        if(type==='add')args.quantity=Number(data.quantity);
        if(type==='publishFlash')Object.assign(args,{flash:{...find('flashes',id),revision:Number(revision)},publish:true});
        if(type==='publishBatch')Object.assign(args,{batch:{...find('batches',id),revision:Number(revision)},publish:true});
        await act(action,args);
      }
      close();
      notify(({end:'活动已结束',add:'已追加发行数量',stop:'已停止领取'})[type]||(publish?'已发布':'已保存草稿'));
    }catch(err){error(err.message||'操作失败，请重试');}
    finally{working=false;}
  });
  return {render,refreshDetail,onRoute:close};
}
