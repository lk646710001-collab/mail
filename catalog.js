import { assignLabels, mapMaige, migrateDictionary } from './dictionary.js?v=4.0.0';
import { migrateFulfillment, updateStockSummary } from './fulfillment.js?v=4.0.0';
import { initMarketing } from './marketing-seed.js?v=4.0.0';
const subtypeOf = (id,kind) => id.startsWith('redpacket') ? 'redpacket' : kind === 'card' ? 'video' : kind === 'recharge' ? 'topup' : 'physical';
const priceRule = () => ({mode:'percent',value:0});
const classNames = {
  flask:'杯壶水具',mug:'杯壶水具',lamp:'桌面照明',backpack:'通勤背包',
  headphones:'头戴耳机',earbuds:'无线耳机',video:'视频会员',topup:'话费充值',redpacket:'红包兑换'
};
const brandNames = {flask:'山栖',mug:'素器',lamp:'微光',backpack:'行野',headphones:'声场',earbuds:'声场',video:'光影权益',topup:'通信服务',redpacket:'悦享礼遇'};
const imageType = p => p.productId.split('-')[0];
const updatedAt = '2026-12-12T02:00:00.000Z';
const unit = (n) => Math.round((n+Number.EPSILON)*100);
const cents = n => unit(n) / 100;

function attributes(p,variant) {
  const parts = variant.split(' · ');
  if (p.subtype==='topup') return {面额:variant};
  if (p.subtype==='video') {
    const legacyPass=['video','video-quarter'].includes(p.productId);
    return {平台:legacyPass?'经典影音':parts[0],时长:parts[1]||'30 天'};
  }
  if (p.subtype==='redpacket') return {券种:parts[0],面额:parts[1]||'10 元'};
  if (parts.length===2) return {款式:parts[0],规格:parts[1]};
  return {款式:variant};
}
function configureSku(p,variant,index) {
  const id=p.offerId+'-'+String(index+1).padStart(3,'0');
  const attrs=attributes(p,variant);
  let basePrice=p.basePrice, stock=p.stock, minQty=1;
  let image=p.image;
  if (p.productId==='flask-studio') {
    attrs['颜色']=attrs['款式'];attrs['容量']=attrs['规格'];delete attrs['款式'];delete attrs['规格'];
    basePrice=cents(31+(index%6)*7.5+Math.floor(index/6)*1.8);
    stock=index===0?0:15+index;
    if(attrs['颜色']==='云雾白') image='/mail/assets/flask-white.webp';
    if(attrs['颜色']==='松石蓝') image='/mail/assets/flask-blue.webp';
    if(attrs['颜色']==='烟灰色') image='/mail/assets/flask-gray.webp';
    if(index===8) minQty=2;
  } else if (p.productId==='video-pass') {
    basePrice=[18,48,138][index%3]+5*Math.floor(index/3);
  } else if(p.productId==='redpacket'||p.productId==='topup-pack'){
    const amount=Number(variant.match(/\d+/)?.[0]||10);
    basePrice=p.productId==='redpacket'?amount:amount*0.98;
  } else if(index>0 && p.productId!=='flask') basePrice=cents(basePrice+index*3);
  const freeShipping=p.kind!=='physical'||!p.noFreight;
  return {id,skuId:id,variant,attrs,basePrice,stock,minQty,image,channelOnSale:p.channelOnSale!==false,
    freeShipping,deliveryReady:p.deliveryReady!==false,rule:null};
}

export function buildOffers(original) {
  const bases=original.map(o=>({...o}));
  const fromBase=(id,base,name,variants,extra={})=>{
    const p=original.find(row=>row.productId===base);
    return {...p,productId:id,offerId:'MG-'+id.toUpperCase(),name,variants,...extra};
  };
  const colors=['鼠尾草绿','云雾白','松石蓝','烟灰色'];
  const sizes=['300 mL','350 mL','400 mL','450 mL','500 mL','650 mL'];
  bases.push(fromBase('flask-studio','flask','山栖随行杯 · 全规格系列',colors.flatMap(c=>sizes.map(n=>c+' · '+n)),{subtitle:'四种配色 · 六档容量'}));
  bases.push(fromBase('video-pass','video','光影视频会员兑换码',['光影视频','星海影视','周末剧场'].flatMap(x=>['30 天','90 天','365 天'].map(y=>x+' · '+y)),{subtitle:'自选平台及会员时长'}));
  bases.push(fromBase('topup-pack','topup','全国手机话费充值',['10 元','20 元','30 元','50 元','100 元'],{subtitle:'全国号码 · 面额自选'}));
  bases.push(fromBase('redpacket','video','生活消费红包券',['商超红包','餐饮红包'].flatMap(x=>['5 元','10 元','20 元'].map(y=>x+' · '+y)),{image:'/mail/assets/redpacket.webp',subtitle:'消费抵扣 · 订单领码',description:'凭兑换码在指定演示商户领取消费抵扣券，券面金额及适用范围以具体规格为准。'}));
  bases.push(fromBase('redpacket-preview','video','周末餐饮红包券',['餐饮红包 · 15 元'],{image:'/mail/assets/redpacket.webp',basePrice:15,deliveryReady:false,subtitle:'使用规则待渠道补齐'}));
  const families=[
    ['flask','不锈钢随行杯',['经典旋盖','便携提环','轻量直筒','旅行宽口','办公长饮','登山窄口','双层保温']],
    ['mug','釉面马克杯',['圆口','直口','粗陶','浮雕','磨砂','叠放','宽柄']],
    ['headphones','头戴式耳机',['轻享','通勤','悦听','云感','声场','舒适','旅行']],
    ['backpack','通勤双肩包',['小径','远行','平原','校园','都市','轻旅','简行']],
    ['earbuds','真无线耳机',['畅听','拾音','月湾','随行','星声','轻羽','原声']],
    ['lamp','桌面阅读灯',['晚风','微光','时光','拂晓','小丘','日落','晴空']]
  ];
  let serial=0;
  for(const [base,label,series] of families) {
    for(const title of series) {
      serial++;
      bases.push(fromBase(base+'-collection-'+serial,base,title+label,['基础款','礼盒款','升级款'],{
        basePrice:serial===8?0:cents(18+serial*1.7),stock:serial%13===0?0:22+serial,
        channelOnSale:serial%14!==0,noFreight:serial%11===0
      }));
    }
  }
  return bases.map(p=>{
    const key=imageType(p),subtype=subtypeOf(p.productId,p.kind);
    const spec={...p,id:p.productId,providerId:'maige',productSource:'channel',subtype,...mapMaige(p.category,subtype),brand:brandNames[key]||'迈戈精选',subcategory:classNames[key]||'其他商品',syncAt:updatedAt};
    spec.rulesText=subtype==='redpacket'?'兑换码仅用于指定演示商户抵扣，按券种使用，不可提现。领取后 90 天内有效。':
      subtype==='video'?'在所选视频平台兑换会员时长；领取后 90 天内兑换，每个兑换码仅可使用一次。':
      subtype==='topup'?'仅充入已确认的手机号；异常或部分到账由渠道核实后处理。':'';
    spec.channelSpuId=spec.offerId;
    spec.skus=spec.variants.map((v,i)=>{
      const sk=configureSku(spec,v,i);
      return {...sk,channelSkuId:sk.id};
    });
    return spec;
  });
}

export function skuQuote(s,p,sku) {
  const rule=sku.rule||s.settings.categoryRules[p.categoryId||p.category]||s.settings.globalRule;
  const pricingBase=sku.baseOverride??sku.basePrice;
  const base=unit(pricingBase), amount=unit(rule.value), ratio=unit(s.settings.ratio);
  const saleCents=rule.mode==='fixed'?base+amount:Math.floor((base*(10000+amount)+5000)/10000);
  const salePrice=saleCents/100, price=Math.ceil(saleCents*ratio/10000);
  const quoteKey=JSON.stringify([base,rule.mode,amount,ratio,sku.variant,sku.minQty,p.productSource,sku.basePrice,...(sku.reselectedAt?[sku.reselectedAt]:[])]);
  const reasons=[];
  if(p.removedAt||sku.removedAt)reasons.push('已从商城移除');
  if(p.productSource!=='platform'){
    if(s.providers?.find(row=>row.id===p.providerId)?.enabled===false)reasons.push('暂停兑换');
    if(p.productSource==='channel' && (!p.channelSpuId||!sku.channelSkuId))reasons.push('渠道编码未匹配');
    if(!sku.channelOnSale) reasons.push('渠道已停售');
    if(!(sku.basePrice>0)) reasons.push('渠道基价无效');
  }
  if(sku.stock < sku.minQty) reasons.push('库存不足起订量');
  if(!Number.isFinite(pricingBase)||pricingBase<=0||price<=0||price>10000000) reasons.push('价格无效');
  if(p.kind==='physical'&&!sku.freeShipping) reasons.push('不满足包邮要求');
  if(p.kind!=='physical'&&!sku.deliveryReady) reasons.push('缺少虚拟交付规则');
  return {pricingBase,effectiveRule:{...rule},salePrice,price,quoteKey,eligible:!reasons.length,reasons};
}
// Keep the original record keys for carts, groups and old orders. Imported goods
// get their own permanent platform codes when they enter the library.
function assignPlatformCodes(s,p) {
  const local=p.productSource==='platform';
  s.nextCatalogNumber??=100001;
  p.platformSpuId??=local?p.id:'SP-'+s.nextCatalogNumber++;
  if(local)p.channelSpuId=null;
  for(const sk of p.skus){
    sk.platformSkuId??=local?sk.id:'SK-'+s.nextCatalogNumber++;
    if(local)sk.channelSkuId=null;
  }
}

export function productCodes(p,sk) {
  return {platformSpuId:p.platformSpuId,platformSkuId:sk.platformSkuId,
    channelSpuId:p.channelSpuId??null,channelSkuId:sk.channelSkuId??null};
}

function migrateProductCodes(s,pool){
  for(const p of s.products){
    assignPlatformCodes(s,p);
    const offer=pool.find(o=>o.productId===p.id && o.offerId===p.offerId);
    for(const record of [p,p.removalSnapshot,...(p.removalHistory||[])]){
      if(!record)continue;
      record.platformSpuId??=p.platformSpuId;
      if(p.productSource!=='channel')continue;
      record.channelSpuId??=offer?.offerId??null;
      for(const sk of record.skus){
        sk.platformSkuId??=p.skus.find(row=>row.id===sk.id)?.platformSkuId;
        sk.channelSkuId??=offer?.skus.find(row=>row.id===sk.id)?.id??null;
      }
    }
  }
  for(const order of s.orders){
    for(const line of order.items){
      const p=s.products.find(row=>row.id===line.productId);
      const sk=p?.skus.find(row=>row.id===line.skuId);
      if(p&&sk){
        for(const [key,value] of Object.entries(productCodes(p,sk)))line[key]??=value;
      }
    }
  }
}

export function updateSummaries(s) {
  updateStockSummary(s);
  for(const p of s.products) {
    p.providerId??=p.productSource==='platform'?'platform':'maige';
    if(p.productSource)assignPlatformCodes(s,p);
    for(const sk of p.skus) {
      if(sk.poolId) sk.stock=s.stockPools[sk.poolId];
      Object.assign(sk,skuQuote(s,p,sk));
    }
    const inLibrary=p.skus.filter(k=>!k.removedAt);
    p.variants=inLibrary.map(k=>k.variant);
    const available=inLibrary.filter(k=>k.onSale&&k.eligible);
    const candidates=available.length?available:inLibrary.length?inLibrary:p.skus;
    const display=candidates.reduce((a,b)=>a.price<=b.price?a:b);
    p.price=display.price;p.basePrice=display.pricingBase;
    p.stock=inLibrary.reduce((sum,k,i,arr)=>sum+(!k.poolId||arr.findIndex(x=>x.poolId===k.poolId)===i?k.stock:0),0);
    p.onSale=available.length>0;
  }
}

export function offerView(s,pool) {
  return pool.map(source=>{
    const offer={...source};
    offer.mapped=assignLabels(s,offer);
    const p=s.products.find(p=>p.id===offer.productId);
    const skus=offer.skus.map(template=>{
      const existing=p?.skus.find(k=>k.id===template.id);
      const imported=Boolean(existing&&!existing.removedAt);
      const sk={...template,...s.channelChanges[template.id],...existing,imported,onSale:existing?.onSale||false};
      if(existing?.removedAt){
        sk.previouslyRemoved=true;
        delete sk.removedAt;
      }
      const quote=skuQuote(s,p?.removedAt?{...p,removedAt:null}:p||offer,sk);
      if(!offer.mapped&&!imported){
        quote.eligible=false;
        quote.reasons.push('经营类目或商品类型未映射、已停用');
      }
      return {...sk,...quote};
    });
    const imported=skus.filter(sk=>sk.imported).length;
    return {...offer,platformSpuId:p?.platformSpuId,skus,imported:imported===skus.length,importedCount:imported,syncAt:s.channelChanges[offer.offerId]?.syncAt||offer.syncAt};
  });
}
function defaultGroups() {
  return [
    ['home','居家生活','house','normal',['居家生活']],['outdoor','运动户外','mountain','normal',['运动户外']],
    ['digital','数码好物','headphones','normal',['数码好物']],['airtime','话费充值','smartphone','topup',[]],
    ['membership','视频会员','ticket','video',[]],['gift','红包兑换','gift','redpacket',[]]
  ].map(([id,name,icon,type,categories],i)=>({id,name,icon,type,categories,skuIds:[],enabled:true,sort:(i+1)*10}));
}
export function instantiateSpu(offer,skus,sort,onSale) {
  const {skus:ignored,...fields}=offer;
  return {...fields,id:offer.productId,sort,redeemed:0,skus:skus.map(sk=>({...structuredClone(sk),onSale})),variants:skus.map(sk=>sk.variant)};
}
const digest=value=>Array.from(value).reduce((sum,c)=>(Math.imul(sum,31)+c.codePointAt(0))>>>0,5381).toString(36);

export function upgradeCatalog(input,pool,{fresh=false,now=Date.now()}={}) {
  if(input.schemaVersion===7) return input;
  if(input.schemaVersion>7) throw new Error('演示存档版本过高，请使用对应版本的商城');
  const s=structuredClone(input);
  if(![3,4,5,6].includes(s.schemaVersion)){
    if(s.schemaVersion!==2) upgradeLegacy(s,pool);
    for(const p of s.products){
      p.productSource??='channel';
      for(const sk of p.skus){
        delete sk.legacyPrice;
        delete sk.legacyQuoteKey;
      }
    }
    for(const o of s.orders) o.fulfillment??='maige';
  }
  if(![4,5,6].includes(s.schemaVersion)){
    s.auditLog=[];s.held=0;s.channelMode='success';
    migrateDictionary(s);
  }
  s.schemaVersion=7;
  migrateProductCodes(s,pool);
  migrateFulfillment(s);
  updateSummaries(s);
  initMarketing(s,now);
  if(!fresh) s.version++;
  return s;
}

function upgradeLegacy(s,pool) {
  s.stockPools={};s.channelChanges={};s.groups=defaultGroups();s.migrations=[];
  s.settings={...s.settings,globalRule:priceRule(),categoryRules:{}};
  for(const p of s.products) {
    const offer=pool.find(o=>o.productId===p.id);
    const fallback={...p,subtype:subtypeOf(p.id,p.kind),offerId:p.offerId||'MG-'+p.id.toUpperCase()};
    const source=offer||fallback;
    Object.assign(p,{brand:source.brand||'迈戈精选',subcategory:source.subcategory||'其他商品',subtype:source.subtype,rulesText:source.rulesText||'',offerId:source.offerId});
    if(p.variants.length>1) s.stockPools[p.id]=p.stock;
    p.skus=p.variants.map((variant,index)=>{
      const known=offer?.skus.find(k=>k.variant===variant);
      const sk={...structuredClone(known||configureSku(fallback,variant,index)),basePrice:p.basePrice,stock:p.stock,onSale:p.onSale};
      if(!known) sk.id=sk.skuId=p.offerId+'-V'+digest(variant);
      if(p.variants.length>1) sk.poolId=p.id;
      if(p.id==='flask'&&variant.includes('云雾白'))sk.image='/mail/assets/flask-white.webp';
      return sk;
    });
  }
  for(const id of ['flask-studio','topup-pack','video-pass','redpacket']) {
    const offer=pool.find(row=>row.productId===id);
    if(!s.products.some(p=>p.id===id)) s.products.push(instantiateSpu(offer,offer.skus,100+s.products.length,true));
  }
  updateSummaries(s);
  const mapLine=line=>{
    if(!line||line.skuId) return;
    const p=s.products.find(p=>p.id===line.productId);
    const sk=p?.skus.find(k=>k.variant===line.variant);
    line.skuId=sk?.id || 'HIST-'+digest(JSON.stringify([line.productId,line.variant]));
    return sk;
  };
  for(const row of s.cart){
    const sk=mapLine(row);if(sk){ row.price??=sk.price;row.quoteKey??=sk.quoteKey; }
  }
  for(const o of s.orders) {
    for(const line of o.items) {
      mapLine(line);
      line.subtype??=s.products.find(p=>p.id===line.productId)?.subtype||subtypeOf(line.productId,o.kind);
    }
    o.subtype??=o.items[0]?.subtype;
  }
  for(const a of s.aftersales) { mapLine(a);for(const row of a.items||[])mapLine(row); }
}
