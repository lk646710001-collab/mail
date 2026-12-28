import { esc, icon } from './shared.js?v=4.0.0';
import { customerText } from './shop-copy.js?v=4.0.0';
import { hasChannels, hasMarketing } from './edition.js?v=4.0.0';
import { flashQuote } from './marketing.js?v=4.0.0';
import { activeDeal, currentPrice, previewTime, dealPrice, dealInfo, productCoupon, promoLinks, homeFlash } from './shop-marketing.js?v=4.0.0';

const fmt = (n) => Number(n || 0).toLocaleString('zh-CN');
const money = (n) => fmt(n) + ' 免疫豆';
const disabled = (v) => v ? 'disabled' : '';
const attr = (name, value) => 'data-' + name + '="' + esc(value) + '"';
const button = (action, label, cls='', attributes='') =>
  '<button type="button" data-browse="'+action+'" class="'+cls+'" '+attributes+'>'+label+'</button>';
const pathOf = () => location.hash.slice(1).split('?')[0] || 'home';
const originParams = () => new URLSearchParams(location.hash.split('?')[1] || '');
const enabled = (s) => s?.onSale && s.eligible && s.stock >= s.minQty;
const unique = (list) => [...new Set(list.filter(Boolean))];
const defaults = () => ({min:'',max:'',wallet:false,term:'',category:'',sub:'',sort:'recommend'});
const zoneDetails = {
  topup:{name:'话费充值',icon:'smartphone',action:'确认充值',verb:'充值'},
  video:{name:'视频会员',icon:'ticket',action:'兑换会员码',verb:'兑换'},
  redpacket:{name:'红包兑换',icon:'gift',action:'兑换红包券',verb:'兑换'}
};
const defaultRules = {
  redpacket:'兑换后在本订单领取券码，按券面使用范围和有效期使用。本地演示券码仅供展示。',
  video:'兑换后在本订单领取会员码，按所选平台及权益期限使用。本地演示会员码仅供展示。'
};
export const buyingSku = (p, item) => p?.skus?.find(s => item.skuId ? s.id===item.skuId : s.variant===item.variant);
export const canBuy = enabled;
export const productImage = (...sources) => esc(sources.find(Boolean) || '/mail/assets/merch.webp');

// Browse filters are scoped to a list. A product link includes its source group and
// filters so a selected SKU cannot silently expand into the rest of the SPU.
export class ShopBrowse {
  constructor({state, nav, bar, header, buy, add, notice}) {
    Object.assign(this,{state,nav,bar,header,buy,add,notice});
    this.filters=new Map();
    this.zonePhones=new Map();
    this.modal=document.getElementById('shop-picker');
    this.modal.addEventListener('click',event=>{
      if(event.target===this.modal) this.modal.close();
      const el=event.target.closest('[data-browse]');
      if(el&&!el.disabled) this.click(el);
    });
    this.modal.addEventListener('input',event=>{
      if(event.target.name==='skuSearch'){
        this.skuSearch=event.target.value;
        this.showSkuSheet(true);
      }
    });
    this.modal.addEventListener('submit',event=>{
      event.preventDefault();
      if(event.target.id==='bean-filter') this.applyRange(event.target);
    });
    this.modal.addEventListener('close',()=>{document.body.classList.remove('sheet-open');this.sheet='';});
  }
  filter(scope=pathOf()) {
    if(!this.filters.has(scope)) this.filters.set(scope,defaults());
    return this.filters.get(scope);
  }
  groups() {return [...(this.state().groups||[])].filter(g=>g.enabled&&(hasChannels||g.type==='normal')).sort((a,b)=>a.sort-b.sort);}
  group(scope) {return scope.startsWith('group/')?this.groups().find(g=>g.id===scope.slice(6)):null;}
  matchesGroup(g,p,s) {
    return g.type==='normal'
      ? (g.categories.includes(p.categoryId)||g.categories.includes(p.subcategory)||g.skuIds.includes(s.id))
      : p.subtype===g.type;
  }
  candidates(p,scope,filter,buyable=true) {
    if(!hasChannels&&(p.productSource!=='platform'||p.subtype!=='physical'))return [];
    const group=this.group(scope);
    if(scope.startsWith('group/')&&!group) return [];
    if(filter.category&&p.categoryId!==filter.category&&p.category!==filter.category || filter.sub&&p.subcategory!==filter.sub) return [];
    const query=filter.term.trim().toLowerCase();
    const common=[p.name,p.brand,p.category,p.productType,p.subcategory,p.subtitle].join(' ').toLowerCase();
    const state=this.state();
    return (p.skus||[]).map(s=>{
      const deal=hasMarketing?flashQuote(state,p,s):null;
      return {...s,deal,displayPrice:currentPrice(s,deal)};
    }).filter(s=>{
      if(group&&!this.matchesGroup(group,p,s)) return false;
      if(buyable&&!enabled(s) || !s.onSale) return false;
      if(filter.min!==''&&s.displayPrice<Number(filter.min)||filter.max!==''&&s.displayPrice>Number(filter.max))return false;
      if(filter.wallet&&s.displayPrice*(s.minQty||1)>this.state().balance)return false;
      return !query||common.includes(query)||[s.id,s.variant,...Object.values(s.attrs||{})].join(' ').toLowerCase().includes(query);
    }).sort((a,b)=>a.displayPrice-b.displayPrice || a.id.localeCompare(b.id));
  }
  entries(scope,filter=this.filter(scope)) {
    return this.state().products.map(p=>({p,skus:this.candidates(p,scope,filter)})).filter(r=>r.skus.length)
      .sort((a,b)=>filter.sort==='price'?a.skus[0].displayPrice-b.skus[0].displayPrice:a.p.sort-b.p.sort);
  }
  detailHash(p,s,scope) {
    const f=this.filter(scope);
    const q=new URLSearchParams({from:scope,sku:s.id});
    for(const k of ['term','category','sub','min','max'])if(f[k]!=='')q.set(k,f[k]);
    if(f.wallet)q.set('wallet','1');
    return 'product/'+encodeURIComponent(p.id)+'?'+q;
  }
  detailContext(id) {
    const q=originParams(), scope=q.get('from')||'home', f=defaults();
    for(const k of ['term','category','sub','min','max']) f[k]=q.get(k)||'';
    f.wallet=q.get('wallet')==='1';
    const p=this.state().products.find(row=>row.id===id);
    return {p,scope,f,skus:p?this.candidates(p,scope,f):[],all:p?this.candidates(p,scope,f,false):[],initial:q.get('sku')};
  }
  filterTools(scope) {
    const f=this.filter(scope);
    const range=f.min!==''||f.max!=='';
    const name=range?(f.min===''?'0':fmt(f.min))+'–'+(f.max===''?'不限':fmt(f.max))+' 豆':'豆数区间';
    return '<div class="browse-filter">'+(this.state().identity==='guest'?'':button('wallet',icon('coins',14)+' 我的余额可兑',f.wallet?'filter-chip on':'filter-chip','aria-pressed="'+f.wallet+'"'))
      +button('range',esc(name)+' '+icon('chevron-down',13),range?'filter-chip on':'filter-chip')
      +button('sort',f.sort==='price'?'豆价升序 '+icon('arrow-up-down',13):'推荐排序 '+icon('arrow-up-down',13),'sort-chip')+'</div>';
  }
  tile(row,scope) {
    const {p,skus}=row,s=skus.find(k=>activeDeal(k.deal))||skus[0];
    const range=skus.some(x=>x.displayPrice!==s.displayPrice) && s===skus[0];
    const badge=activeDeal(s.deal)?'<span class="flash-mark">秒杀</span>':'';
    return '<button class="product-tile" data-to="'+esc(this.detailHash(p,s,scope))+'"><div class="product-image">'+badge+'<img loading="lazy" src="'+productImage(s.image,p.image)+'" alt="'+esc(p.name)+'"></div><h3>'+esc(p.name)+'</h3><p class="sub">'
      +esc(p.subtitle||p.subcategory||p.category)+'</p><div class="tile-bottom">'+dealPrice(s,s.deal,range)+'<small>'+skus.length+' 个规格</small></div>'+(previewTime(s.deal)?'<div class="sale-preview">'+previewTime(s.deal)+'</div>':'')+'</button>';
  }
  catalog(scope) {
    const rows=this.entries(scope);
    return rows.length?'<div class="products-grid">'+rows.map(row=>this.tile(row,scope)).join('')+'</div>'
      :'<div class="empty">'+icon('search-x',27)+'<h3>暂无符合条件的商品</h3>'+button('reset','重置筛选','soft')+'</div>';
  }
  searchLink() {return '<button data-to="search" class="search-button">'+icon('search',16)+' 搜索商品、品牌或规格</button>';}
  home() {
    const s=this.state(), hero=s.products.find(p=>p.id===(hasChannels?'flask':'IP-FLASK'));
    const showHero=hero?.image==='/mail/assets/flask.webp' && hero.name===(hasChannels?'轻量随行保温杯':'专家说随行保温杯') && hero.skus.some(enabled);
    const groupLink=g=>'<button class="category" data-to="group/'+esc(g.id)+'"><i>'+(g.iconImage?'<img src="'+esc(g.iconImage)+'" alt="">':icon(g.icon||'grid-2x2',20))+'</i><span>'+esc(g.name)+'</span></button>';
    const wallet=s.identity==='guest'?'登录查看':fmt(s.balance);
    const groups=this.groups().map(groupLink).join('')+(hasMarketing?promoLinks():'');
    const title=hasChannels?'免疫豆商城':'IP 周边商城';
    return '<header class="topbar"><div class="brand"><span class="brand-tile">'+icon('audio-lines',23)+'</span><div class="brand-copy"><strong>听听专家说</strong><span>'+title+'</span></div></div><button data-to="beans" class="wallet-pill">'+icon('coins',16)+' '+wallet+' <span>免疫豆</span>'+icon('chevron-right',16)+'</button></header>'
      +this.searchLink()+(showHero?'<button class="hero" data-to="product/'+esc(hero.id)+'"><img src="./assets/shop-hero.webp" alt="'+esc(hero.name)+'"><span class="hero-words"><small>本期推荐</small><strong>'+esc(hero.name).replace('保温杯','<br>保温杯')+'</strong><span class="hero-cta">去兑换 '+icon('arrow-right',14)+'</span></span></button>':'')
      +(groups?'<div class="categories">'+groups+'</div>':'')+(hasMarketing?homeFlash(s):'')+'<section id="goods" class="products-section"><div class="section-head"><h2>'+(hasChannels?'精选好物':'精选周边')+'</h2></div>'+this.filterTools('home')+this.catalog('home')+'</section>'+this.bar('home');
  }
  categoryPage() {
    const scope='categories',f=this.filter(scope);
    const products=this.state().products.filter(p=>p.skus.some(enabled));
    const roots=this.state().dictionary.category.filter(c=>products.some(p=>p.categoryId===c.id));
    const active=roots.find(c=>c.id===f.category);
    const subs=unique(products.filter(p=>p.categoryId===f.category&&p.subcategory!==p.category).map(p=>p.subcategory));
    if(!active)f.category='';
    if(!subs.includes(f.sub))f.sub='';
    const select=(action,name,value,active)=>button(action,esc(name),active?'on':'',attr('value',value)+' aria-pressed="'+active+'"');
    return '<div class="pad"><h1>商品分类</h1></div>'+this.searchLink()+'<div class="class-layout"><aside aria-label="一级类目">'
      +select('root','全部','',!f.category)+roots.map(c=>select('root',c.name,c.id,f.category===c.id)).join('')+'</aside><section class="class-results"><h2>'+esc(active?.name||'全部商品')+'</h2>'
      +(subs.length?'<div class="subcategories" aria-label="二级类目">'+select('sub','全部','',!f.sub)+subs.map(c=>select('sub',c,c,f.sub===c)).join('')+'</div>':'')
      +this.filterTools(scope)+this.catalog(scope)+'</section></div>'+this.bar('categories');
  }
  groupPage(id) {
    const scope='group/'+id, g=this.group(scope);
    if(!g)return this.header('商城分组')+'<div class="empty"><h3>该入口已停用</h3><button data-to="home" class="soft">返回商城</button></div>';
    if(g.type!=='normal')return this.virtualPage(scope,g.type,g.name);
    return this.header(g.name)+'<section class="pad">'+this.filterTools(scope)+this.catalog(scope)+'</section>';
  }
  search() {
    const f=this.filter('search');
    return this.header('搜索商品')+'<div class="pad"><form id="search" class="search-form"><input class="search-input" type="search" name="keyword" aria-label="商品关键词" placeholder="商品名、品牌或规格" value="'+esc(f.term)+'"><button class="primary">搜索</button></form></div><section class="pad"><div class="section-head"><h2>'
      +(f.term?'搜索结果':'全部商品')+'</h2></div>'+this.filterTools('search')+this.catalog('search')+'</section>';
  }
  product(id) {
    const ctx=this.detailContext(id);
    if(!ctx.p||(!hasChannels&&(ctx.p.productSource!=='platform'||ctx.p.subtype!=='physical')))return this.header('商品详情')+'<div class="empty">商品不存在</div>';
    if(ctx.p.removedAt||ctx.p.skus.some(sk=>sk.id===ctx.initial&&sk.removedAt)){
      this.setSelection([],ctx.initial);
      return this.header('商品详情',ctx.scope)+'<div class="empty">'+icon('package-open',27)+
        '<h3>'+(ctx.p.removedAt?'商品已下架':'该规格已下架')+'</h3><button data-to="home" class="soft">返回商城</button></div>';
    }
    if(ctx.p.subtype!=='physical')return this.virtualPage(pathOf(),ctx.p.subtype,zoneDetails[ctx.p.subtype]?.name||ctx.p.name,ctx);
    const {p,scope,skus}=ctx;
    this.setSelection(skus,ctx.initial);
    const sku=this.activeSku(skus);

    return this.header('商品详情',scope)+'<div class="detail-image"><img class="detail-img" src="'+productImage(sku?.image,p.image)+'" alt="'+esc(p.name)+'"></div><div class="pad detail-intro">'
      +(sku?dealPrice(sku,sku.deal):'<b>暂不可兑</b>')+'<h1>'+esc(p.name)+'</h1><p class="sub">'+esc(p.subtitle||p.subcategory||p.category)+'</p>'+(hasMarketing?dealInfo(sku?.deal)+productCoupon(this.state()):'')+'</div>'
      +'<section class="section"><h2>兑换规格</h2>'+button('sheet-select','<span class="grow"><b>'+esc(sku?.variant||'当前条件下无可兑换规格')+'</b><small class="sub">'+skus.length+' 个可选规格</small></span>'+icon('chevron-right',18),'list-row',disabled(!sku))+'</section>'
      +'<section class="section info-list"><h2>商品与服务</h2><p>'+esc(p.productType)+'</p>'+(p.description?'<p class="product-description">'+esc(p.description)+'</p>':'')+'<p>配送范围内包邮。发货前可申请整单退款，发货后按包裹和可退数量申请退货。</p></section>'
      +'<div class="takebar"><button data-to="cart" class="link-icon">'+icon('shopping-cart',19)+'购物车</button>'+button('sheet-cart','加入购物车','soft',disabled(!sku))+button('sheet-buy',sku?'立即兑换':'暂不可兑','primary',disabled(!sku))+'</div>';
  }
  setSelection(skus,initial) {
    const path=location.hash;
    if(this.selectionPath!==path || !skus.some(s=>s.id===this.skuId)) {
      if(this.selectionPath===path && this.modal.open && this.sheet==='sku'){
        this.modal.close();
        this.notice('所选规格暂不可兑，请重新选择');
      }
      this.selectionPath=path;
      const s=skus.find(s=>s.id===initial)||skus[0];
      this.skuId=s?.id; this.qty=s?.minQty||1;
    }
  }
  activeSku(skus) {return skus.find(s=>s.id===this.skuId);}
  currentVirtualRows(scope,ctx) {
    return ctx?(ctx.skus.length?[{p:ctx.p,skus:ctx.skus}]:[]):this.entries(scope);
  }
  virtualPage(scope,type,name,ctx) {
    const opts=zoneDetails[type],rows=this.currentVirtualRows(scope,ctx);
    if(!opts)return this.header(name)+'<div class="empty">暂不支持该交付方式</div>';
    const choices=rows.flatMap(({p,skus})=>skus.map(s=>({p,s})));
    this.setSelection(choices.map(x=>x.s),ctx?.initial);
    const selected=choices.find(x=>x.s.id===this.skuId);
    const phone=this.zonePhones.get(scope)||{number:'',confirmed:false};
    const needsFace=type==='topup' && (!phone.confirmed || !selected || phone.skuId!==selected.s.id);
    const subtitle={topup:'充值到指定手机号',video:'在订单中领取会员兑换码',redpacket:'在订单中领取红包券码'}[type];
    const top=this.header(name,ctx?.scope||'home')+'<div class="zone-hero zone-'+type+'"><i>'+icon(opts.icon,29)+'</i><div><h2>'+esc(name)+'</h2><p>'+subtitle+'</p></div></div>';
    const filters=ctx?'':this.filterTools(scope);
    if(!choices.length)return top+'<div class="pad">'+filters+'<div class="empty">当前条件下暂无可兑权益</div></div>';
    const firstAxis=type==='topup'?'':type==='video'?'平台':'券种';
    const axisValue=({p,s})=>s.attrs?.[firstAxis]||s.attrs?.['视频平台']||p.name;
    const axis=selected&&axisValue(selected);
    const visible=firstAxis?choices.filter(row=>axisValue(row)===axis):choices;
    const firstAxisButtons=unique(choices.map(axisValue)).map(v=>button('zone-axis',esc(v),axis===v?'on':'',attr('sku',choices.find(row=>axisValue(row)===v).s.id))).join('');
    const options=visible.map(({s})=>button('zone-sku','<b>'+esc(s.attrs?.['面额']||s.attrs?.['时长']||s.attrs?.['期限']||s.variant)+'</b><small>'+money(s.displayPrice)+(activeDeal(s.deal)?' · 秒杀 <del>'+fmt(s.price)+'</del>':'')+'</small>',!needsFace&&s.id===this.skuId?'zone-option on':'zone-option',attr('sku',s.id)+' '+disabled(type==='topup'&&!phone.confirmed))).join('');
    let account='';
    if(type==='topup') account='<section class="section zone-section"><h2>充值手机号</h2><div class="phone-confirm"><input id="topup-account" aria-label="充值手机号" inputmode="tel" maxlength="11" autocomplete="off" placeholder="请输入 11 位手机号" value="'+esc(phone.number)+'">'+button('phone-confirm',phone.confirmed?'已核对':'确认号码','soft')+'</div></section>';
    const rules=selected?.s.rulesText||selected?.p.rulesText||defaultRules[type]||'';
    return top+account+'<section class="section zone-section">'+filters
      +(firstAxis?'<h2>选择'+firstAxis+'</h2><div class="choices axis-list">'+firstAxisButtons+'</div>':'')
      +'<h2>'+({topup:'选择充值面额',video:'选择会员时长',redpacket:'选择红包面额'}[type])+'</h2><div class="zone-options">'+options+'</div>'+(!needsFace?dealInfo(selected.s.deal):'')+(hasMarketing?productCoupon(this.state()):'')+'</section>'
      +(type==='topup'?'':'<section class="section info-list"><h2>使用规则</h2><p>'+esc(customerText(rules))+'</p>'+ (type==='redpacket'?'<p>有效期以券面和订单标注为准。</p>':'')+'</section>')
      +'<div class="takebar"><div class="amount"><span>应付</span><b>'+ (needsFace?'待选面额':money(selected.s.displayPrice*(selected.s.minQty||1)))+'</b></div>'+button('zone-buy',opts.action,'primary',disabled(needsFace))+'</div>';
  }
  openSheet(kind) {
    this.sheet=kind;
    this.modal.className='browse-sheet';
    if(!this.modal.open) this.modal.showModal();
    document.body.classList.add('sheet-open');
  }
  showRange() {
    const f=this.filter();this.openSheet('range');
    const presets=[['','', '全部'],['','500','500 豆及以下'],['501','1000','501–1,000 豆'],['1001','2000','1,001–2,000 豆'],['2001','','2,001 豆及以上']];
    this.modal.innerHTML='<div class="sheet-head"><h2>免疫豆区间</h2>'+button('close',icon('x',20),'icon-btn','aria-label="关闭"')+'</div><form id="bean-filter"><div class="choices range-presets">'+presets.map(([min,max,label])=>button('preset',label,min===f.min&&max===f.max?'on':'',attr('min',min)+' '+attr('max',max))).join('')+'</div><div class="range-values"><label>最低豆数<input name="min" type="number" inputmode="numeric" min="0" step="1" placeholder="不限" value="'+esc(f.min)+'"></label><span>至</span><label>最高豆数<input name="max" type="number" inputmode="numeric" min="0" step="1" placeholder="不限" value="'+esc(f.max)+'"></label></div><button class="primary wide">应用筛选</button></form>';
  }
  applyRange(form) {
    const {min,max}=form.elements;
    if(!form.reportValidity())return;
    if(min.value!==''&&max.value!==''&&+min.value>+max.value){max.setCustomValidity('最高豆数不能低于最低豆数');max.reportValidity();max.setCustomValidity('');return;}
    Object.assign(this.filter(),{min:min.value,max:max.value});
    this.modal.close(); this.render();
  }
  showSkuSheet(keepSearch=false) {
    const id=decodeURIComponent(pathOf().slice('product/'.length)),ctx=this.detailContext(id),sku=this.activeSku(ctx.skus);
    if(!sku){this.modal.close();this.render();return;}
    const active=document.activeElement?.name==='skuSearch';
    const cursor=active?document.activeElement.selectionStart:0;
    const top=this.modal.querySelector('.sheet-scroll')?.scrollTop||0;
    this.openSheet('sku');
    const attrs=sku.attrs||{},dims=Object.keys(attrs);
    const commonDims=ctx.all.every(s=>dims.every(d=>s.attrs?.[d]) && Object.keys(s.attrs||{}).length===dims.length);
    const searchEnabled=ctx.all.length>=8;
    let optionBlocks='';
    if(searchEnabled&&this.skuSearch){
      const query=this.skuSearch.trim().toLowerCase(),found=ctx.skus.filter(s=>[s.variant,s.id,...Object.values(s.attrs||{})].join(' ').toLowerCase().includes(query));
      optionBlocks='<div class="choices sku-block">'+(found.map(s=>button('sku-hit',esc(s.variant)+' · '+money(s.displayPrice),s.id===sku.id?'on':'',attr('sku',s.id))).join('')||'<p class="sub">没有匹配的可用规格</p>')+'</div>';
    } else {
      optionBlocks=dims.map((d,idx)=>'<fieldset class="sku-block"><legend>'+esc(d)+'</legend><div class="choices">'+unique(ctx.all.map(s=>s.attrs?.[d])).map(v=>{
        const match=ctx.skus.find(s=>s.attrs?.[d]===v&&dims.slice(0,idx).every(k=>s.attrs?.[k]===attrs[k]));
        return button('sku-attr',esc(v),attrs[d]===v?'on':'',attr('dim',d)+' '+attr('value',v)+' '+disabled(!match));
      }).join('')+'</div></fieldset>').join('');
      if(!dims.length||!commonDims) optionBlocks='<div class="choices sku-block">'+ctx.skus.map(s=>button('sku-hit',esc(s.variant),s.id===sku.id?'on':'',attr('sku',s.id))).join('')+'</div>';
    }
    const maxQty=Math.min(sku.stock,999);
    this.qty=Math.max(sku.minQty,Math.min(this.qty,maxQty));
    const exceeded=activeDeal(sku.deal)&&this.qty>sku.deal.available;
    const warning=exceeded?'<p class="form-error" role="alert">本次最多可秒杀 '+fmt(sku.deal.available)+' 件，请减少数量。</p>':'';
    this.modal.innerHTML='<div class="sheet-head"><h2>选择规格</h2>'+button('close',icon('x',20),'icon-btn','aria-label="关闭"')+'</div><div class="sheet-top"><img src="'+productImage(sku.image,ctx.p.image)+'" alt=""><div><h3>'+esc(ctx.p.name)+'</h3>'+dealPrice(sku,sku.deal)+'<small>'+esc(sku.variant)+' · 库存 '+fmt(sku.stock)+'</small></div></div><div class="sheet-scroll">'+dealInfo(sku.deal)+(searchEnabled?'<input id="sku-search" name="skuSearch" type="search" placeholder="搜索规格或 SKU 编号" aria-label="搜索规格" value="'+esc(this.skuSearch||'')+'">':'')+optionBlocks+
    '<div class="row qty-row"><div><b>兑换数量</b><small>'+fmt(sku.minQty)+' 件起兑</small></div><div class="quantity">'+button('sku-minus',icon('minus',14),'','aria-label="减少数量" '+disabled(this.qty<=sku.minQty))+'<span>'+this.qty+'</span>'+button('sku-plus',icon('plus',14),'','aria-label="增加数量" '+disabled(this.qty>=maxQty))+'</div></div>'+warning+'</div><div class="sheet-actions">'+button('sku-submit',this.sheetAction==='cart'?'确认加入购物车':this.sheetAction==='buy'?'确认规格，去兑换':'确定','primary wide',disabled(exceeded))+'</div>';
    this.modal.querySelector('.sheet-scroll').scrollTop=top;
    if(keepSearch&&active){const input=this.modal.querySelector('#sku-search');input?.focus({preventScroll:true});input?.setSelectionRange(cursor,cursor);}
  }
  openSku(action) {this.sheetAction=action;this.skuSearch='';this.showSkuSheet();}
  virtualChoice() {
    const scope=pathOf(),isProduct=scope.startsWith('product/'),ctx=isProduct?this.detailContext(decodeURIComponent(scope.slice(8))):null;
    const choices=this.currentVirtualRows(scope,ctx).flatMap(({p,skus})=>skus.map(s=>({p,s})));
    return choices.find(x=>x.s.id===this.skuId);
  }
  click(el) {
    const action=el.dataset.browse,scope=pathOf(),f=this.filter(scope);
    if(!action)return false;
    if(action==='close'){this.modal.close();return true;}
    if(action==='range'){this.showRange();return true;}
    if(action==='preset'){const form=this.modal.querySelector('form');form.elements.min.value=el.dataset.min;form.elements.max.value=el.dataset.max;this.applyRange(form);return true;}
    if(action==='wallet'){f.wallet=!f.wallet;}
    if(action==='sort'){f.sort=f.sort==='price'?'recommend':'price';}
    if(action==='reset'){Object.assign(f,defaults());}
    if(action==='root'){f.category=el.dataset.value;f.sub='';}
    if(action==='sub'){f.sub=el.dataset.value;}
    if(action.startsWith('sheet-')){this.openSku(action.slice(6));return true;}
    if(action.startsWith('sku-')){
      const ctx=this.detailContext(decodeURIComponent(scope.slice(8))),s=this.activeSku(ctx.skus);
      if(!s){this.modal.close();this.render();return true;}
      if(action==='sku-submit'){
        const qty=this.qty;this.modal.close();
        if(this.sheetAction==='buy')this.buy(ctx.p,s,qty);
        else if(this.sheetAction==='cart')this.add(ctx.p,s,qty);
        else this.render();
        return true;
      }
      if(action==='sku-minus'||action==='sku-plus')this.qty=Math.max(s.minQty,Math.min(s.stock,this.qty+(action==='sku-plus'?1:-1)));
      if(action==='sku-hit')this.skuId=el.dataset.sku;
      if(action==='sku-attr'){
        const dims=Object.keys(s.attrs),idx=dims.indexOf(el.dataset.dim);
        const matches=ctx.skus.filter(opt=>opt.attrs[el.dataset.dim]===el.dataset.value&&dims.slice(0,idx).every(k=>opt.attrs[k]===s.attrs[k]));
        const best=matches.sort((a,b)=>dims.reduce((sum,k)=>sum+Number(b.attrs[k]===s.attrs[k])-Number(a.attrs[k]===s.attrs[k]),0))[0];
        if(best)this.skuId=best.id;
      }
      this.render();this.showSkuSheet();return true;
    }
    if(action==='zone-axis'||action==='zone-sku'){
      this.skuId=el.dataset.sku;
      const phone=this.zonePhones.get(scope);
      if(phone?.confirmed && action==='zone-sku') phone.skuId=this.skuId;
    }
    if(action==='phone-confirm'){
      const number=(document.querySelector('#topup-account')?.value||'').trim();
      if(!/^1\d{10}$/.test(number)){this.notice('请输入有效的 11 位手机号');return true;}
      const previous=this.zonePhones.get(scope);
      this.zonePhones.set(scope,{number,confirmed:true,skuId:previous?.number===number?previous.skuId:null});
    }
    if(action==='zone-buy'){
      const selected=this.virtualChoice();
      if(!selected){this.notice('该规格已失效，请重新选择');return true;}
      const phone=this.zonePhones.get(scope);
      if(selected.p.subtype==='topup'&&(!phone?.confirmed||phone.skuId!==selected.s.id)){this.notice('请先核对号码并选择充值面额');return true;}
      this.buy(selected.p,selected.s,selected.s.minQty||1,phone);return true;
    }
    this.render();return true;
  }
  phoneInput(input) {
    const scope=pathOf();
    this.zonePhones.set(scope,{number:input.value,confirmed:false});
    const ok=document.querySelector('[data-browse="phone-confirm"]');
    if(ok)ok.textContent='确认号码';
    document.querySelectorAll('[data-browse="zone-buy"],[data-browse="zone-sku"]').forEach(b=>{b.disabled=true;});
    document.querySelector('.zone-option.on')?.classList.remove('on');
    const amount=document.querySelector('.takebar .amount b');
    if(amount)amount.textContent='待选面额';
  }
  navigationChanged() {
    if(this.modal.open)this.modal.close();
    this.selectionPath=null;
  }
}
