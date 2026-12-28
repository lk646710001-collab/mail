import {instantiateSpu,updateSummaries} from './catalog.js?v=4.0.0';
import {createDictionary} from './dictionary.js?v=4.0.0';
import {demoUid} from './fulfillment.js?v=4.0.0';
import {providers} from './providers.js?v=4.0.0';

const groups=[
  ['home','居家生活','house'],['outdoor','出行好物','mountain'],['stationery','学习文具','book-open']
];

export function selfSeed(now,address){
  const dictionary=createDictionary();
  dictionary.category=groups.map(([id,name],i)=>({id,name,sort:i*10,enabled:true}));
  dictionary.productType=dictionary.productType.filter(x=>x.subtype==='physical');
  return {version:1,schemaVersion:7,uid:demoUid,dictionary,addresses:[address],balance:12860,held:0,
    ledger:[{id:'LS00001',uid:demoUid,kind:'opening',title:'期初免疫豆余额',createdAt:new Date(now-211*86400000).toISOString()}],
    settings:{ratio:20,globalRule:{mode:'percent',value:0},categoryRules:{}},requests:{},stockPools:{},channelChanges:{},
    groups:groups.map(([id,name,icon],i)=>({id,name,icon,type:'normal',categories:[id],skuIds:[],enabled:true,sort:i*10})),
    products:[],orders:[],cart:[],aftersales:[],auditLog:[]};
}

function ipProducts(){
  const catalog=[
    ['IP-BAG','专家说帆布袋','ip-bag','outdoor','厚帆布 · 肩背手提两用','加宽肩带与内置小口袋，收纳书本和随身物品。',[['原棉色 · 标准款',29],['原棉色 · 加大款',36]]],
    ['IP-NOTE','专家说笔记本','ip-note','stationery','布面精装 · A5','可平摊书写的课堂笔记本，配书签带和松紧绑带。',[['松石绿 · 横线',19],['松石绿 · 方格',19]]],
    ['IP-FLASK','专家说随行保温杯','flask','home','轻量随行 · 500 mL','双层真空不锈钢杯，适合日常通勤与学习。',[['鼠尾草绿 · 500 mL',54]]]
  ];
  return catalog.map(([id,name,key,categoryId,subtitle,description,variants],i)=>{
    const image='/mail/assets/'+key+'.webp',category=groups.find(row=>row[0]===categoryId)[1];
    return {id,name,categoryId,category,subcategory:category,subtitle,description,image,sort:130+i*10,kind:'physical',
      productTypeId:'physical',productType:'实物商品',subtype:'physical',brand:'专家说',redeemed:0,
      productSource:'platform',source:'平台自营',skus:variants.map(([variant,basePrice],n)=>({
        id:id+'-'+n,skuId:id+'-'+n,variant,basePrice,attrs:{规格:variant},image,minQty:1,stock:60+n*20,
        freeShipping:true,onSale:true,rule:null}))};
  });
}

// Existing full demos are upgraded in place without reinserting deleted or edited stock.
export function initEdition(s,edition,pool,{fresh=false}={}){
  if(s.edition)return s;
  s.edition=edition;
  s.identity='verified';
  s.platformMode='success';
  s.legacyOrders=[];
  s.providers=edition==='v1'?[]:providers();
  if(edition!=='v3')Object.assign(s,{flashes:[],batches:[],tickets:[],participations:[]});
  if(fresh){
    if(!s.dictionary.category.some(c=>c.id==='stationery'))s.dictionary.category.push({id:'stationery',name:'学习文具',enabled:true,sort:50});
    s.products.push(...ipProducts());
    if(edition!=='v1'){
      const offer=pool.find(x=>x.providerId==='partner');
      s.products.push(instantiateSpu(offer,offer.skus,145,true));
    }
  }
  updateSummaries(s);
  return s;
}
