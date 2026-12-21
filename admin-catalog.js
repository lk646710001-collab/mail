import { esc, icon } from './shared.js';

const fmt = n => Number(n || 0).toLocaleString('zh-CN');
const money = n => Number.isFinite(Number(n)) ? '¥' + Number(n).toFixed(2) : '—';
const idOf = sku => sku.skuId || sku.id;
const unique = values => [...new Set(values.filter(Boolean))];
const sorted = values => unique(values).sort((a,b)=>a.localeCompare(b,'zh-CN'));
const option = (value,label,current) => '<option value="'+esc(value)+'"'+(value===current?' selected':'')+'>'+esc(label)+'</option>';
const select = (name,title,items,current) => '<label>'+title+'<select name="'+name+'">'+items.map(row=>option(...row,current)).join('')+'</select></label>';
const input = (name,title,value,attrs='') => '<label>'+title+'<input name="'+name+'" value="'+esc(value ?? '')+'" '+attrs+'></label>';
const dataButton = (cmd,title,id='',cls='link',attrs='') => '<button type="button" class="'+cls+'" data-catalog="'+cmd+'" data-id="'+esc(id)+'" '+attrs+'>'+title+'</button>';
const status = (label,color='gray') => '<span class="badge '+color+'"><i></i>'+esc(label)+'</span>';
const title = (name,caption,action='') => '<div class="pagehead"><div><h1>'+name+'</h1><p>'+caption+'</p></div>'+action+'</div>';
const visual = (p,sub) => '<div class="product"><img src="'+esc(p.image)+'" alt=""><div><strong>'+esc(p.name)+'</strong><small>'+esc(sub)+'</small></div></div>';
const table = (cols,body,cls='') => '<div class="table-scroll"><table class="'+cls+'"><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
const cells = values => '<tr>'+values.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
const noRows = (n,msg) => '<tr><td colspan="'+n+'" class="catalog-empty">'+esc(msg)+'</td></tr>';
const priceRange = (skus,field,format) => {
  const all=skus.map(s=>s[field]).filter(Number.isFinite);
  if(!all.length)return '—';
  const min=Math.min(...all),max=Math.max(...all);
  return format(min)+(min===max?'':' – '+format(max));
};
const kindNames={physical:'实物配送',video:'视频会员码',redpacket:'红包兑换码',topup:'话费直充'};
const groupIcons={house:'家居',mountain:'户外',headphones:'数码',gift:'礼品',ticket:'券码',smartphone:'手机',coins:'免疫豆',package:'商品',store:'商城',layers:'分组'};
const ruleModes=[['percent','百分比上浮'],['fixed','每件固定加价']];
const describeRule = rule => !rule?'继承上级规则':rule.mode==='fixed'?'每件 +'+money(rule.value):'上浮 '+Number(rule.value)+'%';
const supportedTypes=[['normal','普通商品分组'],['topup','话费充值专区'],['video','视频会员专区'],['redpacket','红包兑换专区']];
const rangeMatch=(n,min,max)=>(min===''||min==null||n>=Number(min))&&(max===''||max==null||n<=Number(max));
const rangeInputs=(prefix,caption,f,step) => '<fieldset class="c-range"><legend>'+caption+'</legend>'+['Min','Max'].map((suffix,i)=>'<input aria-label="'+caption+(i?'上限':'下限')+'" type="number" min="0" step="'+step+'" name="'+prefix+suffix+'" placeholder="'+(i?'上限':'下限')+'" value="'+esc(f[prefix+suffix]||'')+'">').join('<span>至</span>')+'</fieldset>';
const stamp = value => value ? new Date(value).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
const heading = (label,extra='') => '<div class="panel-head"><h2>'+label+'</h2>'+extra+'</div>';

// Aggregation is deliberately after SKU filtering; stock and price must match the same row.
function matchesSku(p,s,f) {
  const key=(f.q||'').toLowerCase().trim();
  return (!key||[p.name,p.id,p.productId,p.offerId,idOf(s),s.variant].some(v=>String(v||'').toLowerCase().includes(key)))
    &&(!f.brand||p.brand===f.brand)&&(!f.category||p.category===f.category)&&(!f.subtype||p.subtype===f.subtype)
    &&rangeMatch(s.basePrice,f.baseMin,f.baseMax)&&rangeMatch(s.price,f.beanMin,f.beanMax)&&rangeMatch(s.stock,f.stockMin,f.stockMax)
    &&(!f.channel||(f.channel==='on')===s.channelOnSale)
    &&(!f.imported||(f.imported==='yes')===s.imported)
    &&(!f.local||(f.local==='on')===s.onSale);
}

export function createCatalogAdmin({state,act,notify,refresh}) {
  const selected=new Set(), expanded={local:new Set(),channel:new Set()};
  let channelFilter={},localFilter={},page=1,size=20,advanced=false,lastArea='',dialogDraft,submitting=false;
  const layer=document.createElement('dialog');
  layer.className='catalog-dialog';document.body.append(layer);
  layer.setAttribute('aria-labelledby','catalog-dialog-title');
  const source=()=>state().channelOffers||[];
  const owned=()=>state().products||[];
  const allSkus=products=>products.flatMap(p=>(p.skus||[]).map(s=>({p,s})));
  const findSku=(id,products=source())=>allSkus(products).find(({s})=>idOf(s)===id);
  const filtered=(products,f)=>products.map(p=>({p,skus:(p.skus||[]).filter(s=>matchesSku(p,s,f))})).filter(row=>row.skus.length);
  const choices=(values,first)=>[['',first],...sorted(values).map(v=>[v,v])];
  const allCategories=()=>sorted(source().map(p=>p.category));
  const selectedRows=()=>allSkus(source()).filter(({s})=>selected.has(idOf(s)));
  function open(heading,body,large=false) {
    layer.classList.toggle('wide',large);
    layer.innerHTML='<header><h2 id="catalog-dialog-title">'+heading+'</h2>'+dataButton('close',icon('x',18),'','ico','aria-label="关闭"')+'</header><div class="catalog-dialog-body">'+body+'<p class="catalog-error" role="alert" hidden></p></div>';
    if(!layer.open)layer.showModal();
  }
  function close(){layer.close();dialogDraft=undefined;}
  layer.addEventListener('click',e=>{if(e.target===layer)close();});
  layer.addEventListener('close',()=>{dialogDraft=undefined;});
  const footer=(button,extra='')=>'<footer>'+extra+dataButton('close','取消','','secondary')+'<button type="submit" class="primary">'+button+'</button></footer>';
  function filterForm(channel) {
    const f=channel?channelFilter:localFilter,products=channel?source():owned();
    const common=input('q','商品或编号',f.q,'type="search" placeholder="名称、SPU 或 SKU 编号"')+
      select('category','经营类目',choices(products.map(p=>p.category),'全部类目'),f.category)+
      select('subtype','商品类型',[['','全部类型'],...Object.entries(kindNames)],f.subtype);
    const details=select('brand','品牌',choices(products.map(p=>p.brand),'全部品牌'),f.brand)+
      select('channel','渠道状态',[['','全部状态'],['on','渠道可售'],['off','渠道停售']],f.channel)+
      select('imported','选入状态',[['','全部规格'],['no','未选入'],['yes','已选入']],f.imported)+
      rangeInputs('base','渠道基价（元）',f,'0.01')+rangeInputs('bean','预计豆价（豆）',f,'1')+rangeInputs('stock','库存（件）',f,'1');
    return '<form class="catalog-filter" data-cform="filters"><div class="catalog-fields">'+common+
      (channel?'':select('local','售卖状态',[['','全部状态'],['on','已上架'],['off','待上架']],f.local))+'</div>'+
      (channel?'<div class="catalog-fields extra"'+(advanced?'':' hidden')+'>'+details+'</div>':'')+'<div class="catalog-filter-actions"><button class="primary" type="submit">'+icon('search',15)+' 查询</button>'+dataButton('reset','重置','','secondary')+(channel?dataButton('advanced',advanced?'收起筛选':'更多筛选'):'')+'</div></form>';
  }
  const box=(type,id,checked,label)=>'<input type="checkbox" class="catalog-check" aria-label="'+esc(label)+'" data-pick="'+type+'" data-id="'+esc(id)+'"'+(checked?' checked':'')+'>';
  function skuTable(p,skus,channel) {
    const rows=skus.map(s=>{
      const id=idOf(s),why=s.reasons||[];
      const stateCell=channel ? (s.imported?status(s.onSale?'已选 · 已上架':'已选 · 待上架',s.onSale?'green':'amber'):status('未选入')) :status(s.onSale?'已上架':'待上架',s.onSale?'green':'amber');
      return cells([...(channel?[box('sku',id,selected.has(id),'选择规格 '+s.variant)]:[]),'<b>'+esc(s.variant)+'</b><small class="sub">'+esc(id)+'</small>',money(s.basePrice),money(s.salePrice),fmt(s.price),fmt(s.stock),stateCell,
        why.length?'<span class="c-warn">'+esc(why.join('、'))+'</span>':status('符合发布条件','green'),
        channel?dataButton('sync','模拟同步',id):dataButton('skuEdit','管理规格',id)]);
    }).join('');
    return table([...(channel?['选择']:[]),'规格 / SKU 编号','渠道基价','人民币售价','免疫豆','可用库存','本地状态','发布校验','操作'],rows,'sku-table');
  }
  function productTable(rows,channel) {
    const area=channel?'channel':'local';
    const cols=[...(channel?['勾选']:[]),'商品 / SPU','类目 / 品牌','渠道基价','兑换豆数','规格','最近同步','操作'];
    return table(cols,rows.map(({p,skus})=>{
      const id=p.id||p.productId,open=expanded[area].has(id),all=p.skus||[],n=skus.filter(s=>selected.has(idOf(s))).length;
      const actions=dataButton('expand',open?'收起规格':'展开规格',id)+(channel?dataButton('whole','勾整款 ('+all.length+')',id):dataButton('spuEdit','编辑商品',id));
      return cells([...(channel?[box('matched',id,n===skus.length,'勾选本款命中的 '+skus.length+' 个规格')]:[]),visual(p,p.offerId||id),esc(p.category)+'<small class="sub">'+esc(p.brand)+'</small>',
        priceRange(skus,'basePrice',money),priceRange(skus,'price',fmt)+' 豆','<b>'+skus.length+'</b> / '+all.length+' 个<small class="sub">'+(channel?'已选入 '+all.filter(s=>s.imported).length:'已上架 '+all.filter(s=>s.onSale).length)+'</small>',stamp(p.syncAt),'<div class="c-actions">'+actions+'</div>'])+
        (open?'<tr class="sku-expanded"><td colspan="'+cols.length+'">'+skuTable(p,skus,channel)+'</td></tr>':'');
    }).join('')||noRows(cols.length,'未找到符合条件的规格'),'spu-table');
  }
  function renderProducts(channel,requestedStatus='') {
    const area=channel?'channel':'local';
    if (lastArea!==area) {
      page=1;
      if(!channel && requestedStatus)localFilter.local=requestedStatus;
      lastArea=area;
    }
    const f=channel?channelFilter:localFilter;
    const rows=filtered(channel?source():owned(),f);
    const pages=Math.max(1,Math.ceil(rows.length/size));
    page=Math.min(page,pages);
    const shown=rows.slice((page-1)*size,page*size);
    const top=channel?title('迈戈渠道选品','按商品筛选，按规格选择与发布。','<a class="secondary" href="#products">返回商品库</a>'):
      title('商城商品','管理已选商品的规格、库存及售卖状态。','<a class="primary" href="#products?channel=maige">'+icon('package',16)+' 从迈戈选品</a>');
    const selection=channel?'<div class="pickbar"><div>'+dataButton('pagePick','勾选本页命中规格')+'<span>已勾选 <b>'+selected.size+'</b> 个 SKU</span>'+dataButton('clearPick','清空')+'</div>'+dataButton('review','预览导入', '', 'primary',selected.size?'':'disabled')+'</div>':'';
    const nav='<div class="c-pager"><span>共 '+rows.length+' 款 / '+rows.reduce((n,r)=>n+r.skus.length,0)+' 个命中规格</span><div><label>每页 <select data-cpage="size" aria-label="每页款数">'+[20,50,100].map(i=>option(String(i),i+' 款',String(size))).join('')+'</select></label>'+dataButton('prev','上一页','','secondary',page<=1?'disabled':'')+'<span>'+page+' / '+pages+'</span>'+dataButton('next','下一页','','secondary',page>=pages?'disabled':'')+'</div></div>';
    return top+'<section class="panel catalog-panel" data-area="'+area+'">'+heading(channel?'渠道商品池':'本地商品库')+filterForm(channel)+selection+productTable(shown,channel)+nav+'</section>';
  }
  function importReview(publish=true,completed) {
    const rows=selectedRows();
    if(!rows.length&&!completed)return;
    dialogDraft={kind:'import',publish};
    if (completed) {
      const results=completed.items||[];
      const summary=results.map(entry=>{const row=findSku(entry.skuId);return cells([esc(row?.p.name||entry.skuId),esc(row?.s.variant||entry.skuId),esc(({published:'已发布',draft:'待完善 / 待上架',existing:'已在商品库'})[entry.status]||entry.status),esc(entry.reasons?.join('、')||'—')]);}).join('');
      open('导入结果','<p class="c-summary">本次处理 '+results.length+' 个规格</p>'+table(['商品','规格','结果','说明'],summary)+'<footer><a class="secondary" href="#products" data-catalog="library">查看商品库</a>'+dataButton('close','完成','','primary')+'</footer>',true);return;
    }
    const rowsHtml=rows.map(({p,s})=>cells([esc(p.name),esc(s.variant),money(s.salePrice),fmt(s.price),s.imported?'定位已有规格':(publish&&s.eligible?'发布':'存为待上架'),esc(s.reasons?.join('、')||'—')])).join('');
    open('批量导入预览','<form data-cform="import"><div class="c-options"><label><input type="radio" name="publish" value="yes" '+(publish?'checked':'')+'> 导入并发布符合条件的规格</label><label><input type="radio" name="publish" value="no" '+(!publish?'checked':'')+'> 全部导入待上架</label></div><p class="c-summary">已勾选 '+rows.length+' 个规格，已在库 '+rows.filter(r=>r.s.imported).length+' 个。</p>'+table(['商品','规格','人民币售价','豆价','预计处理','校验说明'],rowsHtml)+footer('确认导入')+'</form>',true);
  }
  function skuEdit(id) {
    const row=findSku(id,owned());if(!row)return;
    const {p,s}=row;dialogDraft={kind:'skuEdit',id};
    open('管理商城规格','<form data-cform="skuEdit">'+visual(p,s.variant)+'<p class="c-summary">'+esc(id)+'</p><dl class="details simple"><div><dt>渠道基价 / 人民币售价</dt><dd>'+money(s.basePrice)+' / '+money(s.salePrice)+'</dd></div><div><dt>兑换豆数</dt><dd>'+fmt(s.price)+' 豆</dd></div><div><dt>生效上浮</dt><dd>'+esc(describeRule(s.effectiveRule))+'</dd></div></dl><div class="catalog-fields dialog-fields">'+
      input('stock','库存',s.stock,'required type="number" min="0" step="1"')+
      select('onSale','售卖状态',[['true','已上架'],['false','待上架']],String(s.onSale))+'</div>'+(s.poolId?'<p class="notice">该规格沿用旧商品共享库存。修改数量会从共享池中分配给此规格。</p>':'')+'<p class="c-summary">'+esc((s.reasons||[]).join('、'))+'</p>'+footer('保存规格',dataButton('skuRule','设置此规格加价',id))+'</form>');
  }
  function spuEdit(id){
    const p=owned().find(row=>row.id===id);if(!p)return;
    dialogDraft={kind:'spuEdit',id};
    open('编辑商品','<form data-cform="spuEdit">'+visual(p,p.offerId)+'<div class="catalog-fields dialog-fields">'+input('sort','商品排序',p.sort,'required type="number" min="0" max="99999" step="1"')+'</div>'+footer('保存排序')+'</form>');
  }
  function syncEdit(id) {
    const row=findSku(id);if(!row)return;
    const {p,s}=row;dialogDraft={kind:'sync',id,initial:{basePrice:s.basePrice,stock:s.stock,channelOnSale:s.channelOnSale}};
    open('模拟渠道同步','<form data-cform="sync">'+visual(p,s.variant)+'<div class="catalog-fields dialog-fields">'+
      input('basePrice','渠道基价（元）',s.basePrice,'required type="number" min="0" step="0.01"')+input('stock','渠道库存',s.stock,'required type="number" min="0" step="1"')+
      select('channelOnSale','渠道可售状态',[['true','可售'],['false','停售']],String(s.channelOnSale))+'</div><p class="notice">新基价按当前规则重新计算。已成交订单保留原豆价。</p>'+footer('同步渠道信息')+'</form>');
  }
  function renderSettings(){
    const {ratio,globalRule,categoryRules}=state().settings;
    return title('定价与兑换设置','渠道基价按 SKU、经营类目、全站默认的优先顺序计算售价。',dataButton('ruleEdit','调整定价规则','','primary'))+
      '<section class="panel c-section">'+heading('全站规则')+'<dl class="details simple"><div><dt>每元人民币售价兑换</dt><dd>'+fmt(ratio)+' 免疫豆</dd></div><div><dt>默认上浮</dt><dd>'+esc(describeRule(globalRule))+'</dd></div><div><dt>取整</dt><dd>售价保留两位小数，单件豆价向上取整</dd></div></dl></section>'+
      '<section class="panel c-section">'+heading('经营类目例外')+table(['类目','生效规则','来源','操作'],allCategories().map(c=>cells([esc(c),esc(describeRule(categoryRules?.[c]||globalRule)),categoryRules?.[c]?'类目覆盖':'全站默认',dataButton('categoryRule','调整规则',c)])).join(''))+'</section>'+
      '<section class="panel c-section">'+heading('单规格例外',dataButton('skuRule','设置 SKU 规则','','secondary'))+table(['商品','规格','SKU 编号','例外规则','豆价','操作'],allSkus(owned()).filter(({s})=>s.rule||s.migrationOverride||s.legacyPrice!=null).map(({p,s})=>cells([esc(p.name),esc(s.variant),esc(idOf(s)),esc(s.rule?describeRule(s.rule):'沿用历史人工定价'),fmt(s.price),dataButton('skuRule','编辑',idOf(s))])).join('')||noRows(6,'当前没有单规格例外'))+'</section>';
  }
  function ruleForm(scope='global',key='') {
    const settings=state().settings;
    const candidates=allSkus(owned());
    const row=candidates.find(r=>idOf(r.s)===key)||candidates[0];
    if(scope==='sku'&&!row){notify('请先导入商品规格');return;}
    if(scope==='category'&&!key)key=allCategories()[0];
    if(scope==='sku'&&!key)key=idOf(row.s);
    const rule=scope==='global'?settings.globalRule:scope==='category'?settings.categoryRules?.[key]:row.s.rule;
    dialogDraft={kind:'rule',scope,key};
    const ruleSelection=select('mode','加价方式',[...(scope==='global'?[]:[['inherit','沿用上级规则']]),...ruleModes],rule?.mode||(scope==='global'?'percent':'inherit'));
    const fixedKey=scope==='category'?select('target','经营类目',allCategories().map(c=>[c,c]),key):scope==='sku'?'<label>商城 SKU<input name="target" list="rule-skus" required value="'+esc(key)+'"><datalist id="rule-skus">'+candidates.map(({p,s})=>'<option value="'+esc(idOf(s))+'">'+esc(p.name+' · '+s.variant)+'</option>').join('')+'</datalist></label>':'';
    open('调整定价规则','<form data-cform="rule"><div class="catalog-fields dialog-fields">'+select('scope','调整范围',[['global','全站默认及换豆比例'],['category','经营类目例外'],['sku','单个 SKU 例外']],scope)+fixedKey+
      (scope==='global'?input('ratio','1 元人民币售价折合免疫豆',settings.ratio,'required type="number" min="0.01" max="10000" step="0.01"'):'')+ruleSelection+input('value','上浮值（百分比 / 元）',rule?.value||0,'type="number" min="0" step="0.01" '+(scope!=='global'&&!rule?'disabled':'required'))+
      '</div>'+footer('预览影响')+'</form>');
  }
  function showPricePreview(args,preview) {
    dialogDraft={kind:'rulePublish',args,preview};
    const rows=(preview.changes||[]).map(r=>cells([esc(r.name),esc(r.variant),money(r.oldSalePrice)+' → '+money(r.newSalePrice),fmt(r.oldPrice)+' → '+fmt(r.newPrice)]));
    open('定价变更预览','<form data-cform="publish"><p class="c-summary">影响 <b>'+fmt(preview.count??rows.length)+'</b> 个商城 SKU · 发布后按新价确认兑换</p>'+table(['商品','规格','人民币售价','免疫豆'],rows.join('')||noRows(4,'现有商城规格报价无变化，规则仍对后续商品生效'))+footer('确认发布规则')+'</form>',true);
  }
  const liveGroups=()=>[...(state().groups||[])].sort((a,b)=>a.sort-b.sort);
  function groupMembers(g,rows=allSkus(owned())){
    return rows.filter(({p,s})=>s.onSale&&s.eligible&&(g.type==='normal'?(g.categories?.includes(p.category)||g.categories?.includes(p.subcategory)||g.skuIds?.includes(idOf(s))):p.subtype===g.type));
  }
  function groupPreview(groupsList) {
    return '<div class="mobile-group-preview">'+groupsList.filter(g=>g.enabled).sort((a,b)=>a.sort-b.sort).map(g=>'<div><span>'+icon(g.icon,18)+'</span><small>'+esc(g.name)+'</small></div>').join('')+'</div>';
  }
  function renderGroups(){
    const groups=liveGroups();
    return title('首页分组','管理移动商城首页入口与选品范围。',dataButton('groupNew','新增分组','','primary'))+
      '<section class="panel c-section">'+heading('入口预览')+groupPreview(groups)+'</section>'+
      '<section class="panel">'+heading('分组配置')+table(['入口','收录方式','可兑商品 / SKU','展示顺序','状态','操作'],groups.map(g=>{
        const members=groupMembers(g);
        return cells(['<span class="c-group-icon">'+icon(g.icon,18)+'</span><strong>'+esc(g.name)+'</strong>',g.type==='normal'?'类目 '+g.categories.length+' 项 · 指定 '+g.skuIds.length+' 个 SKU':esc(supportedTypes.find(r=>r[0]===g.type)?.[1]||g.type),unique(members.map(r=>r.p.id)).length+' 款 / '+members.length+' 个',fmt(g.sort),status(g.enabled?'展示中':'已停用',g.enabled?'green':'gray'),dataButton('groupEdit','编辑配置',g.id)]);
      }).join('')||noRows(6,'暂无首页分组'))+'</section>';
  }
  function groupForm(id){
    const original=liveGroups().find(g=>g.id===id);
    const g=original?structuredClone(original):{name:'',icon:'gift',sort:(liveGroups().at(-1)?.sort||0)+10,enabled:true,type:'normal',categories:[],skuIds:[]};
    dialogDraft={kind:'group',group:g};
    const checks=allSkus(owned()).map(({p,s})=>'<label data-search-text="'+esc([p.name,s.variant,idOf(s)].join(' ').toLowerCase())+'"><input type="checkbox" name="skuIds" value="'+esc(idOf(s))+'"'+(g.skuIds.includes(idOf(s))?' checked':'')+'><span>'+esc(p.name+' · '+s.variant)+'<small>'+esc(idOf(s))+'</small></span></label>').join('');
    open(original?'编辑首页分组':'新增首页分组','<form data-cform="group"><div class="catalog-fields dialog-fields">'+input('name','入口名称',g.name,'required maxlength="20"')+
      select('type','入口类型',supportedTypes,g.type)+select('icon','入口图标',Object.entries(groupIcons),g.icon)+input('sort','展示顺序',g.sort,'required type="number" min="0" max="99999" step="1"')+
      select('enabled','展示状态',[['true','展示'],['false','停用']],String(g.enabled))+'</div><div class="group-members"'+(g.type==='normal'?'':' hidden')+'><h3>按经营类目自动收录</h3><div class="c-options">'+allCategories().map(c=>'<label><input type="checkbox" name="categories" value="'+esc(c)+'"'+(g.categories.includes(c)?' checked':'')+'> '+esc(c)+'</label>').join('')+'</div><h3>精确指定 SKU</h3><input class="c-search-sku" type="search" aria-label="查找分组 SKU" placeholder="搜索商品名称、规格或 SKU 编号"><div class="group-skus">'+checks+'</div></div><div id="group-live" class="c-summary"></div>'+footer('保存分组')+'</form>',true);
    livePreview();
  }
  function groupData(form) {
    const f=new FormData(form),normal=f.get('type')==='normal';
    return {...dialogDraft.group,name:String(f.get('name')).trim(),icon:f.get('icon'),type:f.get('type'),sort:Number(f.get('sort')),enabled:f.get('enabled')==='true',categories:normal?f.getAll('categories'):[],skuIds:normal?f.getAll('skuIds'):[]};
  }
  function livePreview(){
    const form=layer.querySelector('[data-cform="group"]');if(!form)return;
    const g=groupData(form),members=groupMembers(g);
    form.querySelector('.group-members').hidden=g.type!=='normal';
    form.querySelector('#group-live').innerHTML='<span class="c-group-icon">'+icon(g.icon,18)+'</span><b>'+esc(g.name||'入口预览')+'</b> · '+unique(members.map(r=>r.p.id)).length+' 款可兑商品 / '+members.length+' 个可兑 SKU'+(g.enabled?'':' · 已停用');
  }
  function currentMatches(){
    return filtered(source(),channelFilter);
  }
  function setSelection(skus,check) {for(const s of skus){const id=idOf(s);if(check)selected.add(id);else selected.delete(id);}}
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-catalog]');if(!el)return;
    const {catalog:cmd,id}=el.dataset;
    const area=lastArea==='channel'?'channel':'local';
    if(cmd==='close'||cmd==='library'){close();return;}
    if(cmd==='advanced'){advanced=!advanced;const extra=el.closest('form').querySelector('.extra');extra.hidden=!advanced;el.textContent=advanced?'收起筛选':'更多筛选';return;}
    if(cmd==='reset'){if(area==='channel')channelFilter={};else localFilter={};page=1;refresh();}
    if(cmd==='expand'){const set=expanded[area];if(set.has(id))set.delete(id);else set.add(id);refresh();}
    if(cmd==='whole'){const p=source().find(p=>(p.id||p.productId)===id);if(p){setSelection(p.skus,true);notify('已勾选整款 '+p.skus.length+' 个规格');refresh();}}
    if(cmd==='pagePick'){for(const row of currentMatches().slice((page-1)*size,page*size))setSelection(row.skus,true);refresh();}
    if(cmd==='clearPick'){selected.clear();refresh();}
    if(cmd==='prev'||cmd==='next'){page+=cmd==='next'?1:-1;refresh();}
    if(cmd==='review')importReview();
    if(cmd==='skuEdit')skuEdit(id);
    if(cmd==='spuEdit')spuEdit(id);
    if(cmd==='sync')syncEdit(id);
    if(cmd==='ruleEdit')ruleForm();
    if(cmd==='categoryRule')ruleForm('category',id);
    if(cmd==='skuRule')ruleForm('sku',id);
    if(cmd==='groupEdit'||cmd==='groupNew')groupForm(id);
  });
  document.addEventListener('change',e=>{
    const el=e.target,form=el.closest('[data-cform]');
    if(el.dataset.pick){
      if(el.dataset.pick==='sku') {if(el.checked)selected.add(el.dataset.id);else selected.delete(el.dataset.id);}
      else {const row=currentMatches().find(({p})=>(p.id||p.productId)===el.dataset.id);if(row)setSelection(row.skus,el.checked);}
      refresh();return;
    }
    if(el.dataset.cpage==='size'){size=Number(el.value);page=1;refresh();return;}
    if(form?.dataset.cform==='group')livePreview();
    if(form?.dataset.cform==='import'&&el.name==='publish')importReview(el.value==='yes');
    if(form?.dataset.cform==='rule'){
      if(el.name==='scope')ruleForm(el.value);
      if(el.name==='target'&&(dialogDraft.scope==='category'||findSku(el.value,owned())))ruleForm(dialogDraft.scope,el.value);
      if(el.name==='mode'){const val=form.elements.value;val.disabled=el.value==='inherit';val.required=!val.disabled;}
    }
  });
  layer.addEventListener('input',e=>{
    if(e.target.matches('.c-search-sku')){
      const term=e.target.value.toLowerCase().trim();
      for(const row of layer.querySelectorAll('[data-search-text]'))row.hidden=!row.dataset.searchText.includes(term);
    }else if(e.target.name==='name')livePreview();
  });
  document.addEventListener('submit',async e=>{
    const form=e.target.closest('[data-cform]');if(!form)return;
    e.preventDefault();if(submitting)return;
    const name=form.dataset.cform,f=Object.fromEntries(new FormData(form));
    if(name==='filters'){
      for(const prefix of ['base','bean','stock'])if(f[prefix+'Min']&&f[prefix+'Max']&&Number(f[prefix+'Min'])>Number(f[prefix+'Max'])){notify('下限不能高于上限');return;}
      if(lastArea==='channel')channelFilter=f;else localFilter=f;page=1;refresh();return;
    }
    const submit=e.submitter;if(submit)submit.disabled=true;
    submitting=true;
    try {
      if(name==='import'){
        const result=await act('product.importBatch',{skuIds:[...selected],publish:f.publish==='yes'});
        importReview(f.publish==='yes',result);selected.clear();refresh();return;
      }
      if(name==='sync'){
        const values={basePrice:Number(f.basePrice),stock:Number(f.stock),channelOnSale:f.channelOnSale==='true'};
        const changes=Object.fromEntries(Object.entries(values).filter(([k,v])=>v!==dialogDraft.initial[k]));
        if(!Object.keys(changes).length){close();notify('渠道数据没有变化');return;}
        await act('channel.sync',{skuId:dialogDraft.id,...changes});
      }
      if(name==='spuEdit')await act('product.update',{productId:dialogDraft.id,changes:{sort:Number(f.sort)}});
      if(name==='skuEdit'){
        const row=findSku(dialogDraft.id,owned()),changes={};
        if(Number(f.stock)!==row.s.stock)changes.stock=Number(f.stock);
        if((f.onSale==='true')!==row.s.onSale)changes.onSale=f.onSale==='true';
        await act('sku.update',{productId:row.p.id,skuId:dialogDraft.id,changes});
      }
      if(name==='rule'){
        const settings=state().settings,args={ratio:settings.ratio,globalRule:settings.globalRule,categoryRules:{...settings.categoryRules}};
        const rule=f.mode==='inherit'?null:{mode:f.mode,value:Number(f.value)};
        if(f.scope==='global'){args.ratio=Number(f.ratio);args.globalRule=rule;}
        if(f.scope==='category'){if(rule)args.categoryRules[f.target]=rule;else delete args.categoryRules[f.target];}
        if(f.scope==='sku'){
          if(!findSku(f.target,owned()))throw new Error('请选择有效的本地 SKU');
          args.skuRules={[f.target]:rule};
        }
        const preview=await act('pricing.preview',args);showPricePreview(args,preview);return;
      }
      if(name==='publish'){
        const {args,preview}=dialogDraft;
        const fresh=await act('pricing.preview',args);
        if(JSON.stringify(fresh.changes)!==JSON.stringify(preview.changes)){
          showPricePreview(args,fresh);
          const warning=layer.querySelector('.catalog-error');warning.textContent='预览期间商品数据已变化，请核对最新价格后重新发布。';warning.hidden=false;return;
        }
        await act('pricing.publish',args);
      }
      if(name==='group')await act('group.save',{group:groupData(form)});
      close();refresh();notify('已保存，商城数据已同步');
    }catch(err){
      const message=err.message||'操作未完成，请重试',error=layer.querySelector('.catalog-error');
      if(layer.open&&error){error.textContent=message;error.hidden=false;error.scrollIntoView({block:'nearest'});}
      else notify(message);
    }
    finally{submitting=false;if(submit)submit.disabled=false;}
  });
  return {renderProducts,renderSettings,renderGroups,onRoute(){if(layer.open)close();lastArea='';}};
}
