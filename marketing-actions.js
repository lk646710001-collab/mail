import { batchStatus, flashStatus } from './marketing.js?v=3.4.0';

const positive=(v,min=1)=>Number.isSafeInteger(v)&&v>=min&&v<=10000000;
function ensure(ok,message){if(!ok)throw new Error(message);}
function get(rows,id){
  const row=rows.find(x=>x.id===id);
  ensure(row,'对应记录不存在，请刷新重试');
  return row;
}
function date(value){
  ensure(typeof value==='string'&&Number.isFinite(Date.parse(value)),'请填写有效的时间');
  return new Date(value).toISOString();
}
function saveHeader(rows,value,publish,prefix,makeId,now){
  const old=value.id?get(rows,value.id):null;
  const name=String(value.name||'').trim();
  ensure(name&&name.length<=60,'名称须为 1 至 60 个字符');
  if(old){
    ensure(value.revision===old.revision,'数据已变化，请重新打开编辑');
    ensure(!old.published||(prefix==='FS'&&flashStatus(old,now)==='未开始'),'已发布的规则不可修改');
  }
  return {id:old?.id||makeId(prefix),name,published:!!old?.published||publish===true,
    revision:(old?.revision||0)+1,createdAt:old?.createdAt||new Date(now).toISOString()};
}
function persist(rows,entry){
  const index=rows.findIndex(e=>e.id===entry.id);
  if(index<0)rows.unshift(entry);
  else rows[index]=entry;
  return {id:entry.id};
}
function saveFlash(s,{flash:f,publish},makeId,now){
  const entry=saveHeader(s.flashes,f,publish,'FS',makeId,now);
  const start=date(f.start),end=date(f.end),cover=f.cover||'';
  ensure(start<end&&(!entry.published||Date.parse(end)>now),'结束时间须晚于开始时间，不能发布已结束的活动');
  ensure(!cover||typeof cover==='string'&&cover.length<=1500000&&
    (/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(cover)||/^\/mail\/assets\/[\w-]+\.webp$/.test(cover)),'请上传有效的活动封面');
  ensure(Array.isArray(f.items)&&f.items.length,'请至少选择一个规格');
  const seen=new Set(),caps=new Map();
  const items=f.items.map(row=>{
    const p=get(s.products,row.productId),sk=get(p.skus,row.skuId);
    const {price,maxQty,maxOrders,limit=null}=row;
    ensure(!sk.removedAt&&!p.removedAt&&!seen.has(sk.id),'规格已移除或重复选择');
    seen.add(sk.id);
    ensure(positive(price)&&price<sk.price,p.name+' 的秒杀价须为低于普通豆价的正整数');
    ensure(positive(maxOrders)&&positive(maxQty)&&maxQty>=sk.minQty,'限购次数须为正整数，限购总件数不能低于起订量');
    ensure(limit===null||positive(limit)&&limit>=sk.minQty,'秒杀限量不能低于起订量');
    const key=maxOrders+'|'+maxQty;
    ensure(!caps.has(p.id)||caps.get(p.id)===key,'同款不同规格须共用限购次数及件数');
    caps.set(p.id,key);
    return {productId:p.id,skuId:sk.id,price,limit,maxQty,maxOrders};
  });
  if(entry.published)for(const a of s.flashes){
    if(a.id===entry.id||!a.published||a.endedAt||a.end<=start||end<=a.start)continue;
    ensure(!a.items.some(item=>seen.has(item.skuId)),'该规格与「'+a.name+'」活动时间重叠');
  }
  return persist(s.flashes,{...entry,start,end,cover,items});
}
function saveBatch(s,{batch:b,publish},makeId,now){
  const entry=saveHeader(s.batches,b,publish,'CP',makeId,now);
  const {kind,quantity,perUser,threshold,amount,rate,cap}=b;
  ensure(positive(quantity)&&positive(perUser)&&perUser<=quantity,'请核对总量和每人限领数量');
  ensure(positive(threshold,0),'使用门槛须为非负整数');
  ensure(kind==='fixed'?positive(amount):kind==='percent'&&Number.isInteger(rate*10)&&rate>=0.1&&rate<=9.9&&positive(cap),
    '请填写有效的减免金额或折扣和最高优惠额');
  const claimStart=date(b.claimStart),claimEnd=date(b.claimEnd),useStart=date(b.useStart),useEnd=date(b.useEnd);
  ensure(claimStart<claimEnd&&useStart<useEnd&&claimEnd<=useEnd,'领取和使用结束时间均须晚于开始时间，领取截止不得晚于使用截止');
  ensure(!entry.published||Date.parse(claimEnd)>now,'不能发布领取时间已结束的券');
  return persist(s.batches,{...entry,kind,quantity,perUser,threshold,claimStart,claimEnd,useStart,useEnd,
    ...(kind==='fixed'?{amount}:{rate,cap})});
}

export function marketingAction(s,a,makeId,now=Date.now()){
  const stamp=new Date(now).toISOString();
  if(a.type==='flash.save')return saveFlash(s,a,makeId,now);
  if(a.type==='coupon.save')return saveBatch(s,a,makeId,now);
  if(a.type==='flash.end'){
    const f=get(s.flashes,a.id);
    ensure(['未开始','进行中'].includes(flashStatus(f,now)),'该活动无法提前结束');
    f.endedAt=stamp;
    f.revision++;
    return {id:f.id};
  }
  const b=get(s.batches,a.type==='coupon.claim'?a.batchId:a.id);
  const issued=s.tickets.filter(t=>t.batchId===b.id);
  const stage=batchStatus(b,issued.length,now);
  if(a.type==='coupon.claim'){
    ensure(stage==='领取中','当前无法领取，'+stage);
    ensure(issued.filter(t=>t.uid===s.uid).length<b.perUser,'已达到每人限领数量');
    const t={id:makeId('TK'),batchId:b.id,uid:s.uid,claimedAt:stamp,status:'unused'};
    s.tickets.unshift(t);
    return {id:t.id};
  }
  ensure(['领取中','待领取','已领完'].includes(stage),'当前券批次不可操作');
  if(a.type==='coupon.add'){
    ensure(positive(a.quantity)&&positive(b.quantity+a.quantity),'追加数量须为正整数且总量不超过一千万张');
    b.quantity+=a.quantity;
  }else if(a.type==='coupon.stop')b.stoppedAt=stamp;
  else throw new Error('不支持的发券操作');
  b.revision++;
  return {id:b.id};
}

export function reserveBenefits(s,o){
  const stamp=o.createdAt;
  if(o.couponId){
    const ticket=get(s.tickets,o.couponId);
    ensure(ticket.uid===o.uid&&ticket.status==='unused','优惠券已被占用，请重新确认');
    Object.assign(ticket,{status:'locked',orderId:o.id,lockedAt:stamp,discount:o.couponDiscount});
  }
  const groups=new Map();
  for(const i of o.items){
    if(!i.flashId)continue;
    const key=i.flashId+'|'+i.productId;
    if(!groups.has(key))groups.set(key,{uid:o.uid,flashId:i.flashId,productId:i.productId,orderId:o.id,
      createdAt:stamp,status:'locked',qty:0,items:[]});
    const row=groups.get(key);
    row.qty+=i.qty;
    row.items.push({skuId:i.skuId,qty:i.qty});
  }
  s.participations.push(...groups.values());
}
export function settleBenefits(s,o,success){
  const stamp=new Date().toISOString();
  if(o.couponId){
    const t=get(s.tickets,o.couponId);
    ensure(t.status==='locked'&&t.orderId===o.id,'锁券与订单不一致');
    if(success)Object.assign(t,{status:'used',usedAt:stamp});
    else{
      t.status='unused';
      delete t.orderId;delete t.lockedAt;delete t.discount;
    }
  }
  for(const row of s.participations)if(row.orderId===o.id&&row.status==='locked'){
    row.status=success?'used':'released';
    row.updatedAt=stamp;
  }
}
