export const templates = {physical:'快递寄送',video:'发放会员码',redpacket:'发放红包券码',topup:'手机号直充'};
const baseTypes = {physical:'实物商品',video:'视频会员',redpacket:'红包券',topup:'话费充值'};
const baseCategories = {home:'居家生活',outdoor:'运动户外',digital:'数码好物',virtual:'虚拟权益'};

// The demo feed supplies category labels and mock type keys. Replace only these
// source keys with the agreed Maige codes when integrating the live feed.
const maigeMap = {
  category: new Map([['居家生活','home'],['运动户外','outdoor'],['数码好物','digital'],['虚拟权益','virtual']]),
  productType: new Map([['physical','physical'],['video','video'],['redpacket','redpacket'],['topup','topup']])
};

export function mapMaige(category, type) {
  return {categoryId:maigeMap.category.get(category), productTypeId:maigeMap.productType.get(type)};
}

export function createDictionary() {
  const rows = entries => Object.entries(entries).map(([id,name],i)=>({id,name,sort:(i+1)*10,enabled:true}));
  return {category:rows(baseCategories),productType:rows(baseTypes).map(row=>({...row,subtype:row.id}))};
}

export function categoryByKey(s,key) {
  return s.dictionary.category.find(row=>row.id===key) || s.dictionary.category.find(row=>row.name===key);
}

export function references(s,kind,id) {
  const count=s.products.filter(p=>p[kind+'Id']===id).length;
  const reasons=[];
  if(count)reasons.push(count+' 款商品');
  if(kind==='category'){
    const groups=s.groups.filter(g=>g.categories.includes(id));
    if(groups.length)reasons.push(groups.length+' 个分组');
    if(s.settings.categoryRules[id])reasons.push('类目定价');
  }
  if(s.edition!=='v1'&&[...maigeMap[kind].values()].includes(id))reasons.push('迈戈映射');
  return reasons;
}

export function assignLabels(s,p) {
  const category=s.dictionary.category.find(c=>c.id===p.categoryId);
  const type=s.dictionary.productType.find(t=>t.id===p.productTypeId);
  p.category=category?.name||'未映射类目';
  p.productType=type?.name||'未映射类型';
  if(p.productSource==='platform')p.subcategory=p.category;
  return category?.enabled && type?.enabled && type.subtype===p.subtype;
}

export function migrateDictionary(s) {
  s.dictionary=createDictionary();
  for(const p of s.products){
    Object.assign(p,mapMaige(p.category,p.subtype));
    assignLabels(s,p);
  }
  const key=name=>categoryByKey(s,name)?.id||name;
  s.settings.categoryRules=Object.fromEntries(Object.entries(s.settings.categoryRules).map(([name,rule])=>[key(name),rule]));
  for(const g of s.groups)g.categories=g.categories.map(key);
}
