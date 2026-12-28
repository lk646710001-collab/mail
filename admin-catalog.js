import { esc, icon } from './shared.js?v=4.0.0';
import { hasChannels, hasMarketing } from './edition.js?v=4.0.0';
import { productEditor, readImage, codePair } from './admin-product.js?v=4.0.0';
import { templates, references } from './dictionary.js?v=4.0.0';
import { channelLookup, matchesCodes } from './catalog-search.js?v=4.0.0';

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
const dictionaryLabels={category:'经营类目',productType:'商品类型'};
const groupIcon=g=>g.iconImage?'<img class="group-image" src="'+esc(g.iconImage)+'" alt="">':icon(g.icon,18);
const groupIcons={house:'家居',mountain:'户外','book-open':'文具',headphones:'数码',gift:'礼品',...(hasChannels?{ticket:'券码',smartphone:'手机'}:{}),coins:'免疫豆',package:'商品',store:'商城',layers:'分组'};
const ruleModes=[['percent','百分比上浮'],['fixed','每件固定加价']];
const describeRule = rule => !rule?'继承上级规则':rule.mode==='fixed'?'每件 +'+money(rule.value):'上浮 '+Number(rule.value)+'%';
const supportedTypes=[['normal','普通商品分组'],...(hasChannels?[['topup','话费充值专区'],['video','视频会员专区'],['redpacket','红包兑换专区']]:[])];
const groupDefaults={normal:'package',topup:'smartphone',video:'ticket',redpacket:'gift'};
const rangeMatch=(n,min,max)=>(min===''||min==null||n>=Number(min))&&(max===''||max==null||n<=Number(max));
const rangeInputs=(prefix,caption,f,step) => '<fieldset class="c-range"><legend>'+caption+'</legend>'+['Min','Max'].map((suffix,i)=>'<input aria-label="'+caption+(i?'上限':'下限')+'" type="number" min="0" step="'+step+'" name="'+prefix+suffix+'" placeholder="'+(i?'上限':'下限')+'" value="'+esc(f[prefix+suffix]||'')+'">').join('<span>至</span>')+'</fieldset>';
const stamp = value => value ? new Date(value).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
const heading = (label,extra='') => '<div class="panel-head"><h2>'+label+'</h2>'+extra+'</div>';

// Aggregation is deliberately after SKU filtering; stock and price must match the same row.
function matchesSku(p,s,f,lookup) {
  return matchesCodes(p,s,f,lookup)
    &&(!f.brand||p.brand===f.brand)&&(!f.category||p.categoryId===f.category)&&(!f.productTypeId||p.productTypeId===f.productTypeId)
    &&rangeMatch(s.basePrice,f.baseMin,f.baseMax)&&rangeMatch(s.price,f.beanMin,f.beanMax)&&rangeMatch(s.stock,f.stockMin,f.stockMax)
    &&(!f.channel||(f.channel==='on')===s.channelOnSale)
    &&(!f.imported||(f.imported==='yes')===s.imported)
    &&(!f.origin||f.origin===p.providerId)
    &&(!f.issue||s.stockShortfall>0||s.stock<s.minQty||!s.channelOnSale)
    &&(!f.local||(f.local==='on')===(s.onSale&&s.eligible));
}

export function createCatalogAdmin({state,act,notify,refresh}) {
  const selected=new Set(), bulk=new Set(), expanded={local:new Set(),channel:new Set()};
  let channelFilter={},localFilter={},removedFilter={},page=1,size=20,advanced=false,lastArea='',dialogDraft,submitting=false;
  const layer=document.createElement('dialog');
  layer.className='catalog-dialog';document.body.append(layer);
  layer.setAttribute('aria-labelledby','catalog-dialog-title');
  const providers=()=>state().providers||[];
  const providerName=p=>providers().find(row=>row.id===p.providerId)?.name||'迈戈';
  const source=()=>state().channelOffers||[];
  const owned=()=>state().products.filter(p=>!p.removedAt).map(p=>({...p,skus:p.skus.filter(k=>!k.removedAt)}));
  const removed=()=>state().products.filter(p=>p.removedAt).map(p=>({...p.removalSnapshot,providerId:p.providerId})).sort((a,b)=>b.removedAt.localeCompare(a.removedAt));
  const allSkus=products=>products.flatMap(p=>(p.skus||[]).map(s=>({p,s})));
  const findSku=(id,products=source())=>allSkus(products).find(({s})=>idOf(s)===id);
  const lookupSku=f=>{
    if(!hasChannels)return null;
    const match=p=>!f.origin||p.providerId===f.origin;
    return channelLookup(state().products.filter(match),source().filter(match),f);
  };
  const filtered=(products,f,lookup=lookupSku(f))=>products.map(p=>({p,skus:p.skus.filter(s=>matchesSku(p,s,f,lookup))})).filter(row=>row.skus.length);
  const choices=(values,first)=>[['',first],...sorted(values).map(v=>[v,v])];
  const dictionaryChoices=kind=>state().dictionary[kind].map(row=>[row.id,row.name+(row.enabled?'':'（停用）')]);
  const allCategories=()=>dictionaryChoices('category');
  const selectedRows=()=>allSkus(source()).filter(({s})=>selected.has(idOf(s)));
  const providerOf=id=>providers().find(row=>row.id===id);
  const batchRows=()=>owned().filter(p=>bulk.has(p.id)&&p.productSource==='channel');
  const batchActions={publish:'上架',unpublish:'下架',remove:'移除'};
  function open(heading,body,large=false) {
    layer.classList.toggle('wide',large);
    layer.innerHTML='<header><h2 id="catalog-dialog-title">'+heading+'</h2>'+dataButton('close',icon('x',18),'','ico','aria-label="关闭"')+'</header><div class="catalog-dialog-body">'+body+'<p class="catalog-error" role="alert" hidden></p></div>';
    if(!layer.open)layer.showModal();
  }
  function close(){layer.close();dialogDraft=undefined;}
  layer.addEventListener('click',e=>{if(e.target===layer)close();});
  layer.addEventListener('close',()=>{dialogDraft=undefined;});
  const footer=(button,extra='')=>'<footer>'+extra+dataButton('close','取消','','secondary')+'<button type="submit" class="primary">'+button+'</button></footer>';
  function renderDictionary(){
    return title('基础数据字典','经营类目与商品类型')+Object.entries(dictionaryLabels).map(([kind,label])=>{
      const list=state().dictionary[kind],type=kind==='productType';
      const action=(cmd,caption,id='',cls='link')=>dataButton(cmd,caption,id,cls,'data-kind="'+kind+'"');
      const columns=['名称',...(type?['交付方式']:[]),'排序','使用情况','状态','操作'];
      const body=list.map(row=>{
        const refs=references(state(),kind,row.id);
        return cells(['<strong>'+esc(row.name)+'</strong>',...(type?[esc(templates[row.subtype])]:[]),
          fmt(row.sort),refs.join(' · ')||'未使用',row.enabled?status('启用中','green'):status('已停用'),
          '<div class="c-actions">'+action('dictEdit','编辑',row.id)+
          (refs.length?'':action('dictDelete','删除',row.id))+'</div>']);
      }).join('');
      return '<section class="panel c-section dictionary-panel">'+heading(label+' · '+list.length,
        action('dictEdit',icon('plus',15)+' 新增'+label,'','secondary'))+
        table(columns,body||noRows(columns.length,'暂无记录'))+'</section>';
    }).join('');
  }
  function dictionaryForm(kind,key,remove){
    const list=state().dictionary[kind],entry=list.find(row=>row.id===key),label=dictionaryLabels[kind];
    const refs=entry?references(state(),kind,key):[];
    dialogDraft={kind,key,version:state().version};
    if(remove){
      open('删除'+label,'<form data-cform="dictDelete"><p>确认删除“'+esc(entry.name)+'”？</p>'+footer('确认删除')+'</form>');
      return;
    }
    const delivery=kind!=='productType'?'':refs.length?
      '<label>交付方式<input value="'+esc(templates[entry.subtype])+'" disabled></label>':
      select('subtype','交付方式',Object.entries(templates).filter(([key])=>hasChannels||key==='physical'),entry?.subtype);
    const sort=entry?.sort??Math.min((list.at(-1)?.sort||0)+10,99999);
    open((entry?'编辑':'新增')+label,'<form data-cform="dictSave"><div class="catalog-fields dialog-fields">'+
      input('name',label+'名称',entry?.name,'required maxlength="32"')+delivery+
      input('sort','排序',sort,'type="number" min="0" max="99999" step="1" required')+
      select('enabled','状态',[['true','启用'],['false','停用']],String(entry?.enabled??true))+'</div>'+
      (refs.length?'<p class="c-summary">'+refs.join(' · ')+'。停用后保留已有商品和关联，暂停新增选用。</p>':'')+
      footer('保存'+label)+'</form>');
  }
  function filterForm(channel,archive) {
    const f=channel?channelFilter:archive?removedFilter:localFilter,products=channel?source():owned();
    const common=input('q','商品或编号',f.q,'type="search" placeholder="名称、SPU 或 SKU 编号"')+
      (hasChannels?input('channelSku','第三方 SKU',f.channelSku,'type="search" placeholder="输入渠道 SKU" autocomplete="off" spellcheck="false"')+
        (!channel?select('origin','商品来源',[['','全部来源'],...(archive?[]:[['platform','平台自营']]),...providers().map(p=>[p.id,p.name])],f.origin):'' ):'')+
      select('category','经营类目',[['','全部类目'],...allCategories()],f.category)+
      select('productTypeId','商品类型',[['','全部类型'],...dictionaryChoices('productType')],f.productTypeId);
    const details=select('brand','品牌',choices(products.map(p=>p.brand),'全部品牌'),f.brand)+
      select('channel','渠道状态',[['','全部状态'],['on','渠道可售'],['off','渠道停售']],f.channel)+
      select('imported','选入状态',[['','全部规格'],['no','未选入'],['yes','已选入']],f.imported)+
      rangeInputs('base','渠道基价（元）',f,'0.01')+rangeInputs('bean','预计豆价（豆）',f,'1')+rangeInputs('stock','库存（件）',f,'1');
    return '<form class="catalog-filter" data-cform="filters"><div class="catalog-fields">'+common+
      (channel||archive?'':select('local','规格状态',[['','全部状态'],['on','在售'],['off','未在售']],f.local)+
        (hasChannels?select('issue','供应状态',[['','全部供应状态'],['stock','库存不足或停售']],f.issue):''))+'</div>'+
      (channel?'<div class="catalog-fields extra"'+(advanced?'':' hidden')+'>'+details+'</div>':'')+'<div class="catalog-filter-actions"><button class="primary" type="submit">'+icon('search',15)+' 查询</button>'+dataButton('reset','重置','','secondary')+(channel?dataButton('advanced',advanced?'收起筛选':'更多筛选'):'')+'</div></form>';
  }
  const box=(type,id,checked,label)=>'<input type="checkbox" class="catalog-check" aria-label="'+esc(label)+'" data-pick="'+type+'" data-id="'+esc(id)+'"'+(checked?' checked':'')+'>';
  function skuSummary(p,skus,archive=false){
    if(p.productSource!=='channel')return '';
    const codes=skus.map(s=>s.channelSkuId).filter(Boolean);
    if(!codes.length)return '<small class="c-warn">SKU 未映射</small>';
    const code='<code>'+esc(codes[0])+'</code>';
    const more=codes.length>1?(archive?dataButton('snapshot','共 '+codes.length+' 个',p.id):
      dataButton('expand','共 '+codes.length+' 个',p.id||p.productId,'link','aria-label="展开或收起渠道 SKU"')):'';
    return '<div class="channel-sku"><span>'+esc(providerName(p))+' SKU</span>'+code+more+'</div>';
  }
  function lookupSummary(hit,rows,channel){
    if(!hit)return '';
    const {s,p,state:kind}=hit;
    if(kind==='missing')return '<div class="sku-check" role="status">当前范围未找到该 SKU</div>';
    if(kind==='partial')return !rows.length&&!channel?'<div class="sku-check" role="status">当前列表无匹配规格'+
      dataButton('findChannelSku','去渠道选品池查询',hit.key)+'</div>':'';
    const stocked=kind==='stock',removed=kind==='removed';
    const label=stocked?'在库':removed?'已移除':'未选入';
    const sale=!s.channelOnSale?'渠道停售':!s.onSale?'已下架':s.eligible?'在售':'暂不可售';
    const action=stocked?dataButton('skuEdit','管理规格',idOf(s)):
      channel?'':dataButton('findChannelSku',removed?'重新选品':'去选品',s.channelSkuId);
    return '<div class="sku-check" role="status">'+status(label,stocked?'green':removed?'gray':'amber')+
      '<code>'+esc(s.channelSkuId)+'</code><strong>'+esc(p.name)+'</strong><span>'+esc(s.variant)+'</span>'+
      (stocked?'<span>'+sale+' · 可用库存 '+fmt(s.stock)+'</span>':'')+action+'</div>';
  }
  function skuTable(p,skus,channel) {
    const rows=skus.map(s=>{
      const id=idOf(s),why=s.reasons||[];
      const label=!s.onSale?'已下架':s.eligible?'在售':'暂不可售';
      const stateCell=channel&&!s.imported?status(s.previouslyRemoved?'曾移除':'未选入'):status((channel?'已选 · ':'')+label,s.onSale&&s.eligible?'green':'amber');
      const skuCodes=[s.platformSkuId&&'平台 SKU '+s.platformSkuId,s.channelSkuId&&providerName(p)+' SKU '+s.channelSkuId];
      return cells([...(channel?[box('sku',id,selected.has(id),'选择规格 '+s.variant)]:[]),'<b>'+esc(s.variant)+'</b>'+
        skuCodes.filter(Boolean).map(v=>'<small class="sub">'+esc(v)+'</small>').join(''),
        money(channel?s.basePrice:s.pricingBase),money(s.salePrice),fmt(s.price),fmt(s.stock)+'<small class="sub">暂扣 '+fmt(s.reservedStock)+'</small>',stateCell,
        why.length?'<span class="c-warn">'+esc(why.join('、'))+'</span>':status('符合发布条件','green'),
        channel?dataButton('sync','模拟同步',id):dataButton('skuEdit','管理规格',id)]);
    }).join('');
    return table([...(channel?['选择']:[]),'规格 / SKU 编号',channel?'渠道基价':'计价基价','人民币售价','免疫豆','可用库存','本地状态','发布校验','操作'],rows,'sku-table');
  }
  function productTable(rows,channel,exact) {
    const area=channel?'channel':'local';
    const cols=channel?['勾选','商品 / SPU','类目 / 品牌','渠道基价','兑换豆数','规格','最近同步','操作']:
      ['商品 / 编号',hasChannels?'来源 / 第三方 SKU':'类目 / 品牌','基价（元）','兑换豆数','在售规格','整款状态','操作'];
    return table(cols,rows.map(({p,skus})=>{
      const id=p.id||p.productId,open=expanded[area].has(id),all=p.skus||[],n=skus.filter(s=>selected.has(idOf(s))).length;
      const actions=dataButton('expand',open?'收起规格':'展开规格',id)+(exact?
        dataButton('pickExact',n?'取消勾选':'勾选该规格',idOf(skus[0])):
        dataButton('whole','勾整款 ('+all.length+')',id));
      const active=all.filter(s=>s.onSale&&s.eligible),platform=p.productSource==='platform';
      const on=all.some(s=>s.onSale);
      const checkbox=hasMarketing&&!platform?box('library',id,bulk.has(id),'选择'+p.name):'';
      const localRow=()=>cells(['<div class="stock-name">'+checkbox+visual(p,p.platformSpuId)+'</div>',
        !hasChannels?esc(p.category)+'<small class="sub">'+esc(p.brand)+'</small>':
          platform?'平台自营<small class="sub">平台发货</small>':esc(providerName(p))+'选品'+skuSummary(p,skus),
        priceRange(skus,'pricingBase',money),'<b class="num">'+priceRange(skus,'price',fmt)+'</b> 豆',
        dataButton('expand',active.length+' / '+all.length+icon(open?'minus':'chevron-down',13),id,'link','aria-label="'+(open?'收起规格':'展开规格')+'" aria-expanded="'+open+'"'),
        active.length?status(active.length===all.length?'在售':'部分在售','green'):
          !platform&&all.every(s=>!s.channelOnSale)?status('渠道已停售','amber'):on?status('暂不可售','amber'):status('已下架'),
        '<div class="c-actions">'+dataButton('spuEdit','编辑商品',id)+dataButton('toggle',on?'下架':'上架',id)+
          (platform?'':dataButton('removeProduct','移除',id,'link c-remove'))+(p.removalSnapshot?dataButton('snapshot','历史快照',id):'')+'</div>']);
      return (channel?cells([box('matched',id,n===skus.length,'勾选本款命中的 '+skus.length+' 个规格'),visual(p,p.offerId||id)+skuSummary(p,skus),esc(p.category)+'<small class="sub">'+esc(p.brand)+'</small>',
        priceRange(skus,'basePrice',money),priceRange(skus,'price',fmt)+' 豆','<b>'+skus.length+'</b> / '+all.length+' 个<small class="sub">已选入 '+all.filter(s=>s.imported).length+'</small>',stamp(p.syncAt),'<div class="c-actions">'+actions+'</div>']):localRow())+
        (open?'<tr class="sku-expanded"><td colspan="'+cols.length+'">'+skuTable(p,skus,channel)+'</td></tr>':'');
    }).join('')||noRows(cols.length,'未找到符合条件的规格'),'spu-table');
  }
  const removedDate=t=>new Date(t).toLocaleString('zh-CN',{hour12:false});
  function archiveTable(rows){
    const headers=['商品 / 编号','移除前豆价','规格数','关联订单','移除时间','状态','操作'];
    return table(headers,rows.map(({p,skus})=>cells([visual(p,p.offerId)+skuSummary(p,skus,true),priceRange(skus,'price',fmt)+' 豆',p.skus.length,
      p.orderCount,removedDate(p.removedAt),status('已移除'),
      '<div class="c-actions">'+dataButton('snapshot','查看快照',p.id)+dataButton('reselect','重新选品',p.id)+'</div>'])).join('')||
      noRows(headers.length,'暂无符合条件的移除记录'),'spu-table');
  }
  function showSnapshot(id,index=0){
    const record=state().products.find(row=>row.id===id);
    if(!record?.removalSnapshot)return;
    const snapshots=[record.removalSnapshot,...(record.removalHistory||[])];
    const p=snapshots[index];
    const picker=snapshots.length>1?'<label>移除时间 <select data-snapshot="'+esc(id)+'">'+
      snapshots.map((row,i)=>option(String(i),removedDate(row.removedAt),String(index))).join('')+'</select></label>':removedDate(p.removedAt);
    const rows=p.skus.map(s=>cells([esc(s.variant)+codePair('SKU',s.platformSkuId,s.channelSkuId,false,providerName(record)),money(s.pricingBase),
      money(s.salePrice),fmt(s.price),fmt(s.stock),!s.channelOnSale?'渠道停售':s.onSale?s.eligible?'在售':'暂不可售':'已下架'])).join('');
    open('移除时商品快照',visual(p,p.category+' · '+p.productType)+codePair('SPU',p.platformSpuId,p.channelSpuId,false,providerName(record))+
      '<p class="c-summary">'+picker+' · 关联 '+p.orderCount+' 笔订单 · 每元 '+fmt(p.ratio)+' 免疫豆</p>'+
      table(['规格 / SKU','计价基价','售价','免疫豆','库存','移除前状态'],rows)+
      '<footer>'+dataButton('close','关闭','','secondary')+(record.removedAt?dataButton('reselect','重新选品',id,'primary'):'')+'</footer>',true);
  }
  function removeProduct(id){
    const p=owned().find(row=>row.id===id);
    if(!p||p.productSource!=='channel'){notify('商品状态已变化，请刷新后重试');return;}
    const version=state().version;
    const confirm=document.createElement('dialog');
    confirm.className='catalog-dialog remove-confirm';
    confirm.setAttribute('aria-labelledby','remove-heading');
    confirm.innerHTML='<header><h2 id="remove-heading">从商城移除商品</h2></header><div class="catalog-dialog-body">'+
      visual(p,p.offerId)+'<p class="c-summary">全部 '+p.skus.length+' 个规格将停止兑换。移除后保留商品快照、订单和售后记录，渠道恢复供货也不会自动上架。'+
      (layer.open?'本次未保存的编辑将被放弃。':'')+'</p><p class="catalog-error" role="alert" hidden></p>'+
      '<footer><button type="button" class="secondary" autofocus>取消</button><button type="button" class="primary">确认移除</button></footer></div>';
    const cancel=confirm.querySelector('.secondary'),submit=confirm.querySelector('.primary');
    cancel.onclick=()=>confirm.close();
    confirm.onclose=()=>confirm.remove();
    confirm.oncancel=event=>{if(submit.disabled)event.preventDefault();};
    submit.onclick=async()=>{
      cancel.disabled=submit.disabled=true;
      try{
        await act('product.remove',{productId:id,version});
        confirm.close();
        if(layer.open)close();
        expanded.local.delete(id);
        removedFilter={};
        refresh();notify('已移除“'+p.name+'”，可在已移除中查看快照');
      }catch(err){
        const message=confirm.querySelector('.catalog-error');
        message.textContent=err.message||'移除失败，请重试';message.hidden=false;
        cancel.disabled=submit.disabled=false;
      }
    };
    document.body.append(confirm);
    confirm.showModal();
  }
  function renderProducts(channel,requestedStatus='') {
    const params=new URLSearchParams(location.hash.split('?')[1]);
    const archive=hasChannels&&!channel&&params.get('tab')==='removed';
    const provider=channel?(providerOf(params.get('channel'))||providers()[0]):null;
    const area=channel?'channel':archive?'removed':'local';
    if (lastArea!==area) {
      page=1;
      selected.clear();bulk.clear();
      if(channel)channelFilter=channelFilter.origin===provider.id?channelFilter:{origin:provider.id};
      if(area==='local'&&hasChannels&&providerOf(params.get('origin')))localFilter={origin:params.get('origin'),issue:params.get('issue')==='stock'?'stock':''};
      if(area==='local' && requestedStatus)localFilter.local=requestedStatus;
      lastArea=area;
    }
    const f=channel?channelFilter:archive?removedFilter:localFilter;
    const hit=lookupSku(f);
    const rows=filtered(channel?source():archive?removed():owned(),f,hit);
    const pages=Math.max(1,Math.ceil(rows.length/size));
    page=Math.min(page,pages);
    const shown=rows.slice((page-1)*size,page*size);
    const top=channel?title('渠道选品',hasMarketing?'按供应商勾选商品与规格，统一预览和发布。':'每次可选入同一商品的多个规格。','<a class="secondary" href="#products">返回商品库</a>'):
      title('商品管理','共 '+owned().length+' 款商品，'+owned().filter(p=>p.onSale).length+' 款在售',
        '<div class="product-tools">'+(hasChannels?'<a class="secondary" href="#products?channel=maige">'+icon('package',16)+' 渠道选品</a>':'')+dataButton('newProduct',icon('plus',16)+' 新增自营商品','','primary')+'</div>');
    const selection=channel?'<div class="pickbar"><div>'+(hasMarketing?dataButton('pagePick','勾选本页命中规格'):'')+'<span>已勾选 <b>'+selected.size+'</b> 个 SKU</span>'+dataButton('clearPick','清空')+'</div>'+dataButton('review','预览导入', '', 'primary',selected.size?'':'disabled')+'</div>':
      !archive&&hasMarketing?batchToolbar(shown):'';
    const picker=channel?'<nav class="library-tabs" aria-label="供应商">'+providers().map(row=>
      '<a href="#products?channel='+esc(row.id)+'" '+(row.id===provider.id?'aria-current="page"':'')+'>'+esc(row.name)+' '+source().filter(p=>p.providerId===row.id).length+(row.enabled?'':' · 暂停兑换')+'</a>').join('')+
      '<a class="link" href="#providers">渠道管理 '+icon('chevron-right',14)+'</a></nav>':'';
    const nav='<div class="c-pager"><span>共 '+rows.length+' 款 / '+rows.reduce((n,r)=>n+r.skus.length,0)+' 个命中规格</span><div><label>每页 <select data-cpage="size" aria-label="每页款数">'+[20,50,100].map(i=>option(String(i),i+' 款',String(size))).join('')+'</select></label>'+dataButton('prev','上一页','','secondary',page<=1?'disabled':'')+'<span>'+page+' / '+pages+'</span>'+dataButton('next','下一页','','secondary',page>=pages?'disabled':'')+'</div></div>';
    const tabs='<div class="library-tabs"><a href="#products" '+(archive?'':'aria-current="page"')+'>在库商品 '+owned().length+'</a>'+
      (hasChannels?'<a href="#products?tab=removed" '+(archive?'aria-current="page"':'')+'>已移除 '+removed().length+'</a>':'')+
      '<a class="link" href="#settings">'+icon('coins',15)+' 1 元 = '+fmt(state().settings.ratio)+' 免疫豆 '+icon('chevron-right',14)+'</a></div>';
    return top+'<section class="panel catalog-panel" data-area="'+area+'">'+(channel?picker:tabs)+
      filterForm(channel,archive)+lookupSummary(hit,rows,channel)+selection+(archive?archiveTable(shown):productTable(shown,channel,!!hit?.s))+nav+'</section>';
  }
  function batchToolbar(shown){
    const picked=batchRows();
    const provider=providerOf(picked[0]?.providerId)||providerOf(localFilter.origin);
    const total=picked.length;
    const all=provider&&shown.some(({p})=>p.providerId===provider.id);
    const actions=Object.entries(batchActions).map(([key,label])=>dataButton('batch','批量'+label,key,key==='remove'?'link c-remove':'link',total?'':'disabled')).join('');
    return `<div class="pickbar"><div>${all?dataButton('pageStock','勾选本页'+esc(provider.name)+'商品',provider.id):''}
      <span>${provider?esc(provider.name)+' · ':''}已选 <b>${total}</b> 款渠道商品</span>${total?dataButton('clearStock','清空'):''}</div>
      <div>${actions}</div></div>`;
  }
  function reviewBatch(operation){
    const list=batchRows();
    const provider=providerOf(list[0]?.providerId);
    if(!hasMarketing||!provider||!batchActions[operation]||!list.every(p=>p.providerId===provider.id))return;
    const label=batchActions[operation];
    dialogDraft={kind:'batch',operation,providerId:provider.id,productIds:list.map(p=>p.id),expectedVersion:state().version};
    const notice=operation==='remove'?'所选商品将全部停止兑换，保留移除快照，原订单和售后继续履约。':
      operation==='publish'?'仅上架符合发布条件的规格。':'停止新的兑换，原订单和售后继续履约。';
    open('批量'+label+'商品','<form data-cform="batch"><p><strong>'+esc(provider.name)+' · '+list.length+' 款商品</strong></p>'+
      '<p class="c-summary">'+notice+'</p>'+table(['商品','平台 SPU','可售规格 / 规格数'],
        list.map(p=>cells([esc(p.name),esc(p.platformSpuId),p.skus.filter(s=>s.eligible).length+' / '+p.skus.length])).join(''))+footer('确认'+label)+'</form>',true);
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
    open(esc(providerName(rows[0].p))+' · 导入预览','<form data-cform="import"><div class="c-options"><label><input type="radio" name="publish" value="yes" '+(publish?'checked':'')+'> 导入并发布符合条件的规格</label><label><input type="radio" name="publish" value="no" '+(!publish?'checked':'')+'> 全部导入待上架</label></div><p class="c-summary">已勾选 '+rows.length+' 个规格，已在库 '+rows.filter(r=>r.s.imported).length+' 个。</p>'+table(['商品','规格','人民币售价','豆价','预计处理','校验说明'],rowsHtml)+footer('确认导入')+'</form>',true);
  }
  function editProduct(id,skuId){
    const p=owned().find(row=>row.id===id);
    if(id&&!p)return;
    dialogDraft=productEditor({p,state:state(),layer,open,footer,skuId});
  }
  function toggleProduct(id){
    const p=owned().find(row=>row.id===id);
    if(!p)return;
    const onSale=!p.skus.some(sk=>sk.onSale),count=p.skus.filter(sk=>sk.eligible).length;
    if(onSale&&!count){notify('没有可售规格，请核对基价、库存与发布条件');return;}
    dialogDraft={id,onSale,version:state().version};
    const verb=onSale?'上架':'下架';
    open(verb+'商品','<form data-cform="toggle">'+visual(p,p.offerId||id)+'<p class="c-summary">'+
      (onSale?'将上架 '+count+' 个可售规格，其他规格保持下架。':'全部规格将停止兑换，已成交的订单可继续履约。')+'</p>'+footer('确认'+verb)+'</form>');
  }
  function syncEdit(id) {
    const row=findSku(id);if(!row)return;
    const {p,s}=row,stock=s.onHandStock??s.stock;
    dialogDraft={kind:'sync',id,expectedSyncAt:p.syncAt,initial:{basePrice:s.basePrice,stock,channelOnSale:s.channelOnSale}};
    open('模拟渠道同步','<form data-cform="sync">'+visual(p,s.variant)+'<div class="catalog-fields dialog-fields">'+
      input('basePrice','渠道基价（元）',s.basePrice,'required type="number" min="0" step="0.01"')+input('stock','渠道库存',stock,'required type="number" min="0" step="1"')+
      select('channelOnSale','渠道可售状态',[['true','可售'],['false','停售']],String(s.channelOnSale))+'</div><p class="notice">'+(s.baseOverride!=null?'商城计价基价已设为 '+money(s.baseOverride)+'，同步后保留。':'商城按新基价重新计算。')+'已成交订单保留原豆价。</p>'+footer('同步渠道信息')+'</form>');
  }
  function renderSettings(){
    const {ratio,globalRule,categoryRules}=state().settings;
    return title('定价与兑换设置','按规格基价计算。加价优先采用规格规则，其次为类目规则，最后为全站默认。',dataButton('ruleEdit','调整定价规则','','primary'))+
      '<section class="panel c-section">'+heading('全站规则')+'<dl class="details simple"><div><dt>每元人民币售价兑换</dt><dd>'+fmt(ratio)+' 免疫豆</dd></div><div><dt>默认上浮</dt><dd>'+esc(describeRule(globalRule))+'</dd></div><div><dt>取整</dt><dd>售价保留两位小数，单件豆价向上取整</dd></div></dl></section>'+
      '<section class="panel c-section">'+heading('经营类目例外')+table(['类目','生效规则','来源','操作'],allCategories().map(([c,name])=>cells([esc(name),esc(describeRule(categoryRules?.[c]||globalRule)),categoryRules?.[c]?'类目覆盖':'全站默认',dataButton('categoryRule','调整规则',c)])).join(''))+'</section>'+
      '<section class="panel c-section">'+heading('单规格例外',dataButton('skuRule','设置 SKU 规则','','secondary'))+table(['商品','规格','SKU 编号','例外规则','豆价','操作'],allSkus(owned()).filter(({s})=>s.rule).map(({p,s})=>cells([esc(p.name),esc(s.variant),esc(idOf(s)),esc(describeRule(s.rule)),fmt(s.price),dataButton('skuRule','编辑',idOf(s))])).join('')||noRows(6,'当前没有单规格例外'))+'</section>';
  }
  function ruleForm(scope='global',key='') {
    const settings=state().settings;
    const candidates=allSkus(owned());
    const row=candidates.find(r=>idOf(r.s)===key)||candidates[0];
    if(scope==='sku'&&!row){notify('请先添加商品规格');return;}
    if(scope==='category'&&!key)key=allCategories()[0][0];
    if(scope==='sku'&&!key)key=idOf(row.s);
    const rule=scope==='global'?settings.globalRule:scope==='category'?settings.categoryRules?.[key]:row.s.rule;
    dialogDraft={kind:'rule',scope,key};
    const ruleSelection=select('mode','加价方式',[...(scope==='global'?[]:[['inherit','沿用上级规则']]),...ruleModes],rule?.mode||(scope==='global'?'percent':'inherit'));
    const fixedKey=scope==='category'?select('target','经营类目',allCategories(),key):scope==='sku'?'<label>商城 SKU<input name="target" list="rule-skus" required value="'+esc(key)+'"><datalist id="rule-skus">'+candidates.map(({p,s})=>'<option value="'+esc(idOf(s))+'">'+esc(p.name+' · '+s.variant)+'</option>').join('')+'</datalist></label>':'';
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
    return rows.filter(({p,s})=>s.onSale&&s.eligible&&(g.type==='normal'?(g.categories?.includes(p.categoryId)||g.categories?.includes(p.subcategory)||g.skuIds?.includes(idOf(s))):p.subtype===g.type));
  }
  function groupPreview(groupsList) {
    return '<div class="mobile-group-preview">'+groupsList.filter(g=>g.enabled).sort((a,b)=>a.sort-b.sort).map(g=>'<div><span>'+groupIcon(g)+'</span><small>'+esc(g.name)+'</small></div>').join('')+'</div>';
  }
  function renderGroups(){
    const groups=liveGroups();
    return title('首页分组','管理移动商城首页入口与选品范围。',dataButton('groupNew','新增分组','','primary'))+
      '<section class="panel c-section">'+heading('入口预览')+groupPreview(groups)+'</section>'+
      '<section class="panel">'+heading('分组配置')+table(['入口','收录方式','可兑商品 / SKU','展示顺序','状态','操作'],groups.map(g=>{
        const members=groupMembers(g);
        return cells(['<span class="c-group-icon">'+groupIcon(g)+'</span><strong>'+esc(g.name)+'</strong>',g.type==='normal'?'类目 '+g.categories.length+' 项 · 指定 '+g.skuIds.length+' 个 SKU':esc(supportedTypes.find(r=>r[0]===g.type)?.[1]||g.type),unique(members.map(r=>r.p.id)).length+' 款 / '+members.length+' 个',fmt(g.sort),status(g.enabled?'展示中':'已停用',g.enabled?'green':'gray'),dataButton('groupEdit','编辑配置',g.id)]);
      }).join('')||noRows(6,'暂无首页分组'))+'</section>';
  }
  function groupForm(id){
    const original=liveGroups().find(g=>g.id===id);
    const g=original?structuredClone(original):{name:'',icon:groupDefaults.normal,sort:(liveGroups().at(-1)?.sort||0)+10,enabled:true,type:'normal',categories:[],skuIds:[]};
    dialogDraft={kind:'group',group:g};
    const checks=allSkus(owned()).map(({p,s})=>'<label data-search-text="'+esc([p.name,s.variant,idOf(s)].join(' ').toLowerCase())+'"><input type="checkbox" name="skuIds" value="'+esc(idOf(s))+'"'+(g.skuIds.includes(idOf(s))?' checked':'')+'><span>'+esc(p.name+' · '+s.variant)+'<small>'+esc(idOf(s))+'</small></span></label>').join('');
    const categories=state().dictionary.category.filter(c=>c.enabled||g.categories.includes(c.id)).map(c=>
      '<label><input type="checkbox" name="categories" value="'+esc(c.id)+'"'+(g.categories.includes(c.id)?' checked':'')+'> '+esc(c.name)+(c.enabled?'':'（停用）')+'</label>').join('');
    open(original?'编辑首页分组':'新增首页分组','<form data-cform="group"><div class="catalog-fields dialog-fields">'+input('name','入口名称',g.name,'required maxlength="20"')+
      select('type','入口类型',supportedTypes,g.type)+input('sort','展示顺序',g.sort,'required type="number" min="0" max="99999" step="1"')+
      select('enabled','展示状态',[['true','展示'],['false','停用']],String(g.enabled))+'</div>'+
      '<div class="group-art"><span class="c-group-icon" data-icon-preview></span><div class="catalog-fields">'+select('icon','默认图标',Object.entries(groupIcons),g.icon)+'</div>'+
      '<input type="file" accept="image/jpeg,image/png,image/webp" aria-label="分组图标" hidden><button type="button" class="secondary" data-file>'+icon('arrows-up-from-line',15)+' <span></span></button><button type="button" class="link" data-default>恢复默认</button></div>'+
      '<div class="group-members"'+(g.type==='normal'?'':' hidden')+'><h3>按经营类目自动收录</h3><div class="c-options">'+categories+'</div><h3>精确指定 SKU</h3><input class="c-search-sku" type="search" aria-label="查找分组 SKU" placeholder="搜索商品名称、规格或 SKU 编号"><div class="group-skus">'+checks+'</div></div><div id="group-live" class="c-summary"></div>'+footer('保存分组')+'</form>',true);
    const file=layer.querySelector('[type=file]'),upload=layer.querySelector('[data-file]'),reset=layer.querySelector('[data-default]');
    const submit=layer.querySelector('[type=submit]'),error=layer.querySelector('.catalog-error');
    upload.onclick=()=>file.click();
    reset.onclick=()=>{g.iconImage='';error.hidden=true;livePreview();};
    file.onchange=async()=>{
      if(!file.files.length)return;
      upload.disabled=submit.disabled=reset.disabled=true;
      try{
        g.iconImage=await readImage(file.files[0],144);
        error.hidden=true;
        if(file.isConnected)livePreview();
      }catch(err){
        error.textContent=err.message||'图标读取失败';
        error.hidden=false;error.scrollIntoView({block:'nearest'});
      }finally{
        upload.disabled=submit.disabled=reset.disabled=false;
        file.value='';
      }
    };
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
    form.querySelector('[data-icon-preview]').innerHTML=groupIcon(g);
    form.querySelector('[data-file] span').textContent=g.iconImage?'替换图标':'上传图标';
    form.querySelector('[data-default]').hidden=!g.iconImage;
    form.querySelector('#group-live').innerHTML='<span class="c-group-icon">'+groupIcon(g)+'</span><b>'+esc(g.name||'入口预览')+'</b> · '+unique(members.map(r=>r.p.id)).length+' 款可兑商品 / '+members.length+' 个可兑 SKU'+(g.enabled?'':' · 已停用');
  }
  function currentMatches(){
    return filtered(source(),channelFilter);
  }
  function setSelection(skus,check) {
    if(!skus.length)return;
    if(check&&!hasMarketing&&selected.size){
      const previous=findSku(selected.values().next().value)?.p;
      if(previous?.productId!==findSku(idOf(skus[0]))?.p.productId){notify('一次只能选择一款商品，请先清空已选规格');return;}
    }
    for(const s of skus){const id=idOf(s);if(check)selected.add(id);else selected.delete(id);}
  }
  function pickStock(p,check){
    if(!hasMarketing||p?.productSource!=='channel')return;
    if(!check){bulk.delete(p.id);return;}
    if(bulk.size&&batchRows().some(r=>r.providerId!==p.providerId)){notify('请分渠道批量处理，先清空已选商品');return;}
    bulk.add(p.id);
  }
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-catalog]');if(!el)return;
    const {catalog:cmd,id}=el.dataset;
    const area=lastArea==='channel'?'channel':'local';
    if(cmd==='close'||cmd==='library'){if(cmd==='library')localFilter={};close();return;}
    if(cmd==='advanced'){advanced=!advanced;const extra=el.closest('form').querySelector('.extra');extra.hidden=!advanced;el.textContent=advanced?'收起筛选':'更多筛选';return;}
    if(cmd==='reset'){if(area==='channel')channelFilter={origin:channelFilter.origin};else if(lastArea==='removed')removedFilter={};else localFilter={};page=1;bulk.clear();refresh();}
    if(cmd==='removeProduct')removeProduct(id);
    if(cmd==='snapshot')showSnapshot(id);
    if(cmd==='findChannelSku'){
      const origin=(lastArea==='removed'?removedFilter:localFilter).origin;
      const hit=lookupSku({channelSku:id,origin});
      if(hit?.p)expanded.channel.add(hit.p.id||hit.p.productId);
      channelFilter={channelSku:id,origin:hit?.p?.providerId||providerOf(origin)?.id||source().find(p=>p.skus.some(s=>s.channelSkuId?.toLowerCase().includes(id.toLowerCase())))?.providerId||'maige'};
      location.hash='products?channel='+channelFilter.origin;
      return;
    }
    if(cmd==='reselect'){
      const p=state().products.find(p=>p.id===id);
      if(p){if(layer.open)close();channelFilter={q:p.offerId,origin:p.providerId};expanded.channel.add(id);location.hash='products?channel='+p.providerId;}
    }
    if(cmd==='expand'){const set=expanded[area];if(set.has(id))set.delete(id);else set.add(id);refresh();}
    if(cmd==='pickExact'){const row=findSku(id);if(row)setSelection([row.s],!selected.has(id));refresh();}
    if(cmd==='whole'){const p=source().find(p=>(p.id||p.productId)===id);if(p){setSelection(p.skus,true);if(p.skus.every(sk=>selected.has(idOf(sk))))notify('已勾选整款 '+p.skus.length+' 个规格');refresh();}}
    if(hasMarketing&&cmd==='pagePick'){for(const row of currentMatches().slice((page-1)*size,page*size))setSelection(row.skus,true);refresh();}
    if(hasMarketing&&cmd==='pageStock'){
      for(const {p} of filtered(owned(),localFilter).slice((page-1)*size,page*size))if(p.providerId===id)pickStock(p,true);
      refresh();
    }
    if(cmd==='clearStock'){bulk.clear();refresh();}
    if(cmd==='batch')reviewBatch(id);
    if(cmd==='clearPick'){selected.clear();refresh();}
    if(cmd==='prev'||cmd==='next'){page+=cmd==='next'?1:-1;refresh();}
    if(cmd==='review')importReview();
    if(cmd==='skuEdit')editProduct(findSku(id,owned())?.p.id,id);
    if(cmd==='newProduct'||cmd==='spuEdit')editProduct(id);
    if(cmd==='toggle')toggleProduct(id);
    if(cmd==='sync')syncEdit(id);
    if(cmd==='ruleEdit')ruleForm();
    if(cmd==='categoryRule')ruleForm('category',id);
    if(cmd==='skuRule')ruleForm('sku',id);
    if(cmd==='groupEdit'||cmd==='groupNew')groupForm(id);
    if(cmd==='dictEdit'||cmd==='dictDelete')dictionaryForm(el.dataset.kind,id,cmd==='dictDelete');
  });
  document.addEventListener('change',e=>{
    const el=e.target,form=el.closest('[data-cform]');
    if(el.dataset.pick){
      if(el.dataset.pick==='library')pickStock(owned().find(p=>p.id===el.dataset.id),el.checked);
      else if(el.dataset.pick==='sku'){const row=findSku(el.dataset.id);if(row)setSelection([row.s],el.checked);}
      else {const row=currentMatches().find(({p})=>(p.id||p.productId)===el.dataset.id);if(row)setSelection(row.skus,el.checked);}
      refresh();return;
    }
    if(el.dataset.cpage==='size'){size=Number(el.value);page=1;refresh();return;}
    if(el.dataset.snapshot){showSnapshot(el.dataset.snapshot,Number(el.value));return;}
    if(form?.dataset.cform==='group'){
      if(el.name==='type')form.elements.icon.value=groupDefaults[el.value];
      livePreview();
    }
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
      if(lastArea==='channel')channelFilter={...f,origin:channelFilter.origin};else if(lastArea==='removed')removedFilter=f;else localFilter=f;
      bulk.clear();page=1;refresh();return;
    }
    const submit=e.submitter;if(submit)submit.disabled=true;
    submitting=true;
    try {
      if(name==='batch'&&hasMarketing){
        const {providerId,operation,productIds,expectedVersion}=dialogDraft;
        const result=await act('product.batch',{providerId,operation,productIds,expectedVersion});
        bulk.clear();close();refresh();notify('已'+batchActions[operation]+' '+fmt(result.count)+' 款商品');return;
      }
      if(name==='import'){
        const reselected=selectedRows().filter(({s})=>s.previouslyRemoved);
        const result=await act('product.importBatch',{skuIds:[...selected],publish:f.publish==='yes'});
        if(reselected.length){
          const ids=unique(reselected.map(({p})=>p.offerId));
          localFilter=ids.length===1?{q:ids[0]}:{};
          selected.clear();channelFilter={};page=1;
          close();location.hash='products';
          notify('已重新加入商品库，'+result.published+' 个规格在售，'+result.draft+' 个待上架');
          return;
        }
        importReview(f.publish==='yes',result);selected.clear();refresh();return;
      }
      if(name==='sync'){
        const values={basePrice:Number(f.basePrice),stock:Number(f.stock),channelOnSale:f.channelOnSale==='true'};
        const changes=Object.fromEntries(Object.entries(values).filter(([k,v])=>v!==dialogDraft.initial[k]));
        if(!Object.keys(changes).length){close();notify('渠道数据没有变化');return;}
        await act('channel.sync',{skuId:dialogDraft.id,expectedSyncAt:dialogDraft.expectedSyncAt,...changes});
      }
      if(name==='product'){
        const payload=dialogDraft.read();
        await act('product.save',payload);
        if(!payload.product.id){page=1;localFilter={};if(lastArea==='removed')location.hash='products';}
      }
      if(name==='toggle'){
        const {id,onSale,version}=dialogDraft;
        await act('product.update',{productId:id,version,changes:{onSale}});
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
      if(name==='dictSave'||name==='dictDelete'){
        const {kind,key:id,version}=dialogDraft;
        if(name==='dictDelete')await act('dictionary.delete',{kind,id,version});
        else await act('dictionary.save',{kind,version,entry:{id,name:f.name,sort:Number(f.sort),enabled:f.enabled==='true',subtype:f.subtype}});
      }
      close();refresh();notify('已保存，商城数据已同步');
    }catch(err){
      const message=err.message||'操作未完成，请重试',error=layer.querySelector('.catalog-error');
      if(layer.open&&error){error.textContent=message;error.hidden=false;error.scrollIntoView({block:'nearest'});}
      else notify(message);
    }
    finally{submitting=false;if(submit)submit.disabled=false;}
  });
  return {renderProducts,renderSettings,renderGroups,renderDictionary,onRoute(){if(layer.open)close();lastArea='';}};
}
