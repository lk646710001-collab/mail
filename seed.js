import {buildOffers,upgradeCatalog,updateSummaries,productCodes} from './catalog.js?v=4.0.0';
import {demoUid} from './fulfillment.js?v=4.0.0';
import {selfSeed,initEdition} from './edition-seed.js?v=4.0.0';

const catalog = [
  ['flask', '轻量随行保温杯', '500 mL · 双层真空锁温', '居家生活', 'physical', 1280, 136, 326, ['鼠尾草绿 · 500 mL', '云雾白 · 500 mL'], '轻盈的不锈钢杯身搭配旋拧密封杯盖，适合通勤、阅读和短途出行。'],
  ['headphones', '无线头戴式耳机', '柔软耳罩 · 蓝牙连接', '数码好物', 'physical', 2680, 64, 182, ['雾灰色'], '柔软包耳设计，可调节头梁，支持蓝牙连接，适合日常听课和通勤。'],
  ['mug', '日常陶瓷马克杯', '细腻釉面 · 350 mL', '居家生活', 'physical', 680, 108, 487, ['奶油白 · 350 mL'], '厚实陶瓷与宽把手设计，适合温水、咖啡及茶饮。'],
  ['backpack', '城市轻行双肩包', '轻装通勤 · 18 L', '运动户外', 'physical', 1980, 52, 216, ['标准款 · 18 L'], '适合通勤与周末轻旅行，分区收纳日常物品。'],
  ['earbuds', '便携无线蓝牙耳机', '真无线 · 随身充电盒', '数码好物', 'physical', 1680, 80, 159, ['标准款'], '紧凑充电盒便于随身携带，支持移动设备蓝牙配对。'],
  ['lamp', '桌面阅读灯', '柔和照明 · 桌面陪伴', '居家生活', 'physical', 1480, 48, 127, ['标准款'], '为书桌和床头提供柔和光线，适合近距离阅读。'],
  ['video', '影音会员月卡', '数字卡券 · 兑换后领取', '虚拟权益', 'card', 800, 800, 743, ['月卡 · 30 天'], '兑换后在订单中查看模拟卡密及有效期。演示卡密仅用于本地展示。'],
  ['topup', '手机话费直充', '10 元面值 · 充值到指定号码', '虚拟权益', 'recharge', 1000, 356, 398, ['10 元话费'], '确认后向指定模拟手机账户充值，可在订单中查看到账进度。'],
];

const candidateRows = [
  ['flask-mini','轻量随行保温杯 · 迷你款','350 mL · 轻便随行','居家生活','physical',46.5,72,0,['鼠尾草绿 · 350 mL'],'同系列小容量杯身，便于放入小包携带。','flask'],
  ['mug-large','日常陶瓷马克杯 · 大容量','450 mL · 宽口陶瓷','居家生活','physical',39.9,55,0,['奶油白 · 450 mL'],'大容量宽口杯，适合茶饮及咖啡。','mug'],
  ['video-quarter','影音会员季卡','数字卡券 · 90 天权益','虚拟权益','card',96,186,0,['季卡 · 90 天'],'兑换后领取模拟卡密并查看有效期。','video']
];

const channelOfferId = id => 'MG-' + id.toUpperCase();
export const channelOfferPool = buildOffers([
  ...candidateRows,
  ...catalog.map(([id,name,subtitle,category,kind,price,stock,redeemed,variants,description]) =>
    [id,name,subtitle,category,kind,price/20,stock,redeemed,variants,description,id])
].map(([productId,name,subtitle,category,kind,basePrice,stock,,variants,description,imageId])=>({
  offerId:channelOfferId(productId),productId,name,subtitle,category,kind,source:'迈戈商城',basePrice,
  variants,description,stock,image:'/mail/assets/'+imageId+'.webp'
})));

// A second physical supplier uses its own identifiers, stock and settlement prices.
for(const base of ['backpack','mug','lamp','flask','headphones']){
  const p=structuredClone(channelOfferPool.find(row=>row.id===base));
  p.providerId='partner';
  p.source='星选';
  p.id=p.productId='partner-'+base;
  p.channelSpuId=p.offerId='XS-'+base.toUpperCase();
  p.skus.forEach((sk,index)=>{
    sk.id=sk.skuId=sk.channelSkuId=p.offerId+'-'+(index+1);
    sk.stock=25+index;
    sk.basePrice+=2;
  });
  channelOfferPool.push(p);
}

const demoAddress=()=>({id:'address-demo',name:'林晓',phone:'13800000018',region:'上海市 上海市 浦东新区',detail:'锦绣路 88 号 2 栋 801 室',isDefault:true});
export function createLegacySeed(now = Date.now()) {
  const products = catalog.map(([id, name, subtitle, category, kind, price, stock, redeemed, variants, description], index) => ({
    id, name, subtitle, category, kind, price, stock, redeemed, variants, description,
    image: '/mail/assets/' + id + '.webp', sort: (index + 1) * 10, basePrice: price / 20, onSale: true, source: '迈戈商城',offerId:channelOfferId(id)
  }));
  const address=demoAddress();
  const day = 86400000;
  const date = days => new Date(now - days * day).toISOString();
  const sampleOrders = [
    ['flask', 'pending_ship', 0.05, 'native'], ['mug', 'shipped', 1, 'native'], ['video', 'completed', 2, 'native'],
    ['lamp', 'completed', 4, 'native'], ['backpack', 'completed', 12, 'legacy'], ['mug', 'completed', 210, 'legacy']
  ];
  const orders = sampleOrders.map(([id, status, days, source], i) => {
    const p = products.find(row => row.id === id);
    const createdAt = date(days);
    const orderId = 'EX' + createdAt.slice(0, 10).replaceAll('-', '') + String(8090 - i);
    const events = [{title: '兑换成功，免疫豆已扣除', time: createdAt}];
    const shipped = p.kind === 'physical' && status !== 'pending_ship';
    const completed = status === 'completed';
    if (shipped) events.push({title: '商品已发出', time: date(days - 0.2)});
    if (completed) events.push({title: p.kind === 'card' ? '卡券已发放' : '已确认收货', time: date(days - 0.5)});
    return {id: orderId, channelId: 'MG' + orderId.slice(2), source, status, kind: p.kind, uid:demoUid,
      items: [{productId:id, name:p.name, image:p.image, variant:p.variants[0], price:p.price, qty:1, refundedQty:0}],
      total:p.price, refunded:0, createdAt, updatedAt: events.at(-1).time, address:p.kind === 'physical' ? {...address} : null, account:'',
      shipment:shipped ? {carrier:'顺丰速运', tracking:'SFDEMO300100' + i} : null,
      delivery: p.kind === 'card' ? {code:'DEMO-MONTH-0286', expiresAt:date(-60)} : null, timeline:events };
  });
  const oldestFirst = [...orders].reverse();
  const opening = 12860 + orders.reduce((sum, o) => sum + o.total, 0);
  let balance = opening;
  const ledger = [{id:'LS00001', orderId:'', title:'期初免疫豆余额', delta:opening, balance, createdAt:date(211)}];
  for (const [i,o] of oldestFirst.entries()) {
    balance -= o.total;
    ledger.unshift({id:'LS0000' + (i+2), orderId:o.id, title:'商品兑换 · ' + o.items[0].name, delta:-o.total, balance, createdAt:o.createdAt});
  }
  const forReturn = orders[3];
  const line = forReturn.items[0];
  const after = {id:'AS2026018071', orderId:forReturn.id, productId:line.productId, variant:line.variant, qty:1,
    amount:line.price, reason:'收到的商品存在瑕疵', status:'requested', createdAt:date(0.4), updatedAt:date(0.4),
    requiresReturn:true, items:[{productId:line.productId,variant:line.variant,qty:1}], carrier:'',tracking:'',note:'',
    timeline:[{title:'已提交售后申请',time:date(0.4)}]};
  return {version:1, products, orders, cart:[],addresses:[address],balance,ledger,aftersales:[after],settings:{ratio:20},
    requests:{}};
}

// Keep previews out of the persisted order book and the fulfillment queue.
export function orderExamples({demoStartedAt, uid,edition,products}) {
  const cases = [
    ['confirming', 'maige', 'flask', 1],
    ['pending_ship', 'platform', 'mug', 12],
    ['shipped', 'maige', 'backpack', 36],
    ['processing', 'maige', 'topup', 48],
    ['completed', 'platform', 'lamp', 72],
    ['refunded', 'platform', 'earbuds', 96],
    ['failed', 'maige', 'headphones', 120],
    ['cancelled', 'maige', 'flask', 144],
  ];
  return cases.filter(([status])=>edition!=='v1'||status!=='processing').map(([status, fulfillment, productId, hours], index) => {
    const local=edition==='v1';
    if(local)fulfillment='platform';
    const preview=local?products[index%products.length]:null;
    const [, name,,, kind, total,,, variants] = preview?[null,preview.name,null,null,'physical',preview.price,null,null,[preview.skus[0].variant]]:catalog.find(row => row[0] === productId);
    const date = (minutes=0) => new Date(demoStartedAt - hours*3600000 + minutes*60000).toISOString();
    const createdAt = date(), serial = '0' + (index+1);
    const payment = status==='confirming'?(local?'checking':'held'):['cancelled','failed'].includes(status)?'released':'paid';
    const channel = fulfillment==='maige', refunded = status==='refunded';
    const subtype = kind==='recharge'?'topup':'physical';
    const item = {productId:'EXAMPLE-'+productId, skuId:'EXAMPLE-SKU-'+serial, name,
      image:preview?.image||'/mail/assets/'+productId+'.webp', variant:variants[0], subtype, qty:1, refundedQty:refunded?1:0,
      productSource:channel?'channel':'platform', price:total, basePrice:total/20, salePrice:total/20,
      ratio:20, rule:{mode:'percent',value:0}};
    const timeline = [{time:createdAt, title:payment==='paid'?'兑换成功，免疫豆已扣除':'已暂扣免疫豆，正在确认订单'}];
    if(local&&payment!=='paid')timeline[0].title='已提交订单，正在核对扣豆结果';
    const step = (minutes,title) => ({time:date(minutes),title});
    let shipment = null;
    if (status==='shipped' || status==='completed') {
      const events = [step(60,'顺丰速运已揽收'),step(180,'包裹已到达上海转运中心')];
      if (status==='completed') events.push(step(1440,'包裹已签收'));
      shipment = {carrier:'顺丰速运', tracking:'SFDEMO8800'+serial, events, updatedAt:events.at(-1).time};
      timeline.push(events[0]);
      if (status==='completed') timeline.push(step(1500,'已确认收货'));
    }
    if (status==='processing') timeline.push(step(1,'充值已受理，等待到账'));
    if (refunded) timeline.push(step(20,'已提交整单退款申请'), step(45,'退款成功，免疫豆已退回'));
    if (status==='failed') timeline.push(step(2,local?'未扣除免疫豆，库存已释放':'兑换失败，已释放暂扣的免疫豆'));
    if (status==='cancelled') timeline.push(step(1,'用户申请取消兑换'),step(2,local?'订单已取消，库存已释放':'订单已取消，已释放暂扣的免疫豆和库存'));
    const marketing=edition!=='v3'?{}:status==='completed'?{couponId:'TK-SAMPLE-01',couponName:'全场满减券',couponDiscount:200}:
      status==='confirming'?{flashDiscount:400}:{};
    const paid=total-(marketing.flashDiscount||0)-(marketing.couponDiscount||0);
    Object.assign(item,{paid,originalPrice:total,price:total-(marketing.flashDiscount||0),couponDiscount:marketing.couponDiscount||0});
    if(marketing.flashDiscount)Object.assign(item,{flashId:'FS-SAMPLE',flashName:'随行保温杯限时抢兑',flashDiscount:400});
    return {isSample:true, id:'EX-SAMPLE-'+serial, channelId:channel && payment==='paid'?'MG-SAMPLE-'+serial:null,
      source:'native', fulfillment, uid, status, kind, subtype, payment, stockStatus:payment==='paid'?'deducted':payment, items:[item], originalTotal:total,total:paid,...marketing,
      refunded:refunded?total:0, createdAt, updatedAt:timeline.at(-1).time, shipment, delivery:null, timeline,
      account:kind==='recharge'?'13800000018':'',
      address:kind==='physical'?{name:'林晓',phone:'13800000018',region:'上海市 浦东新区',detail:'锦绣路 88 号 2 栋 801 室'}:null};
  });
}

export function createSeed(now = Date.now(),edition='v3') {
  const s=edition==='v1'?selfSeed(now,demoAddress()):upgradeCatalog(createLegacySeed(now),channelOfferPool,{fresh:true,now});
  s.demoStartedAt=now;
  const image='/mail/assets/mug.webp',name='专家说纪念杯',variant='奶油白 · 350 mL';
  const p={id:'SP-DEMO-MUG',productSource:'platform',source:'平台自营',brand:'专家说',
    category:'居家生活',categoryId:'home',subcategory:'居家生活',productTypeId:'physical',productType:'实物配送',
    kind:'physical',subtype:'physical',sort:120,redeemed:2,name,image,subtitle:'专家说定制款',description:'陶瓷杯身，适合日常饮用。',
    skus:[{id:'SK-DEMO-MUG',skuId:'SK-DEMO-MUG',variant,attrs:{规格:variant},stock:50,basePrice:32,
      image,minQty:1,freeShipping:true,rule:null,onSale:true}]};
  s.products.push(p);
  updateSummaries(s);
  const sk=p.skus[0];
  const item={productId:p.id,skuId:sk.id,...productCodes(p,sk),variant,name,image,price:sk.price,qty:1,refundedQty:0,productSource:'platform',
    basePrice:sk.basePrice,salePrice:sk.salePrice,rule:sk.effectiveRule,ratio:s.settings.ratio,subtype:p.subtype};
  for(const [i,status] of ['pending_ship','shipped'].entries()){
    const createdAt=new Date(now-(i*48+2)*3600000).toISOString();
    const updatedAt=i?new Date(now-86400000).toISOString():createdAt;
    const o={id:'EX-DEMO-SP0'+(i+1),channelId:null,source:'native',fulfillment:'platform',payment:'paid',
      status,stockStatus:'deducted',kind:'physical',subtype:'physical',uid:s.uid,items:[{...item}],total:sk.price,refunded:0,createdAt,updatedAt,
      address:{...s.addresses[0]},account:'',shipment:null,delivery:null,timeline:[{title:'兑换成功，免疫豆已扣除',time:createdAt}]};
    if(i){
      const events=[{time:updatedAt,title:'平台已登记发货 · 中通快递'}];
      o.shipment={carrier:'中通快递',tracking:'ZTDEMO2002',events,updatedAt,shippedAt:updatedAt};
      o.timeline.push(...events);
      const requestedAt=new Date(now-3600000).toISOString();
      s.aftersales.push({id:'AS-DEMO-SP02',uid:s.uid,orderId:o.id,status:'requested',createdAt:requestedAt,updatedAt:requestedAt,
        requiresReturn:true,productId:p.id,skuId:sk.id,variant,qty:1,amount:sk.price,reason:'收到的商品有破损',
        items:[{productId:p.id,skuId:sk.id,variant,qty:1}],note:'',timeline:[{time:requestedAt,title:'已提交售后申请'}]});
    }
    s.orders.push(o);
    s.ledger.push({id:'LS-DEMO-SP0'+(i+1),uid:s.uid,orderId:o.id,kind:'debit',amount:-sk.price,delta:-sk.price,
      held:0,title:'商品兑换 · '+name,createdAt});
  }
  s.ledger.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  let balance=s.balance;
  for(const row of s.ledger){
    row.balance=balance;
    if(row.kind==='opening')row.delta=row.amount=balance;
    balance-=row.delta;
  }
  s.orders.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  return initEdition(s,edition,channelOfferPool,{fresh:true});
}
