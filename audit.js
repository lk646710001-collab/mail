import {providerName} from './providers.js?v=4.0.0';
// Keep only business fields. Do not persist form payloads, addresses or image data.
const find=(rows,id)=>rows.find(row=>row.id===id);
const rule=r=>!r?'跟随上级':r.mode==='fixed'?'加 ¥'+r.value:'上浮 '+r.value+'%';
const price=n=>n==null?'':'¥'+n.toFixed(2);
const modes={success:'接单成功',timeout:'响应超时',failed:'明确拒单'};
const status={
  confirming:'待确认',failed:'下单失败',pending_ship:'待发货',shipped:'已发货',processing:'充值中',
  completed:'已完成',refunded:'已退豆',approved:'待退豆',requested:'待审核',rejected:'已拒绝',
  awaiting_return:'待寄回',returned:'已寄回',held:'已暂扣',paid:'已实扣',released:'已释放',
  closed:'已关闭',cancelled:'已取消',deducted:'已实扣',checking:'扣豆核对中'
};

export function sampleAuditLog(now=Date.now()){
  const entries=[
    ['商品','新增自营商品','保温饭盒 · DEMO-SP01','规格','未建档','浅绿 800 mL，库存 40 件'],
    ['商品','迈戈选品','随行杯 · MG-DEMO-01','选入状态','未选入','待上架'],
    ['经营类目','新增经营类目','办公用品','状态','','启用'],
    ['商品类型','新增商品类型','文创周边','交付方式','','实物配送'],
    ['首页分组','替换分组图标','居家生活','入口图标','默认图标','自定义图片'],
    ['调价','发布定价规则','全站定价','每元免疫豆','18','20'],
    ['调价','规格调价','随行杯 · MG-DEMO-01','人民币售价与豆价','¥50.00 · 1,000 豆','¥55.00 · 1,100 豆'],
    ['上下架','整款上架','随行杯 · MG-DEMO-01','商城状态','已下架','已上架'],
    ['履约','查原单确认接单','EX-DEMO-01','免疫豆状态','暂扣 1,100 豆','实扣 1,100 豆'],
    ['履约','迈戈物流同步','EX-DEMO-01 · MG-DEMO-ORDER01','物流状态','待发货','已揽收 · SFDEMO1001','迈戈接口'],
    ['渠道同步','同步迈戈规格','随行杯 · MG-DEMO-01','库存与状态','30 件 · 渠道在售','0 件 · 渠道停售','迈戈接口'],
    ['商品','移除迈戈商品','随行杯 · MG-DEMO-01','商城商品库','已选入','已移除，留存快照'],
    ['履约','自营发货','EX-DEMO-02','快递单号','待发货','中通快递 · ZTDEMO2002'],
    ['上下架','整款下架','保温饭盒 · DEMO-SP01','商城状态','已上架','已下架'],
    ['售后','审核通过','EX-DEMO-02 · AS-DEMO-02','售后状态','待审核','待寄回'],
    ['售后','更新处理备注','AS-DEMO-02','处理备注','','已签收退件，验收通过'],
    ['退款','自营确认退款','EX-DEMO-02 · AS-DEMO-02','累计退豆','0','980'],
    ['售后','驳回售后','AS-DEMO-03','处理备注','','申请规格与寄回商品不一致'],
    ['退款','退款待核对','EX-DEMO-01 · AS-DEMO-01','核对结果','应退 1,100 豆','回传 900 豆，暂缓退豆','迈戈接口'],
    ['退款','迈戈退款核对完成','AS-DEMO-01 · MG-RF-DEMO01','累计退豆','0','1,100','迈戈接口'],
    ['履约','查原单确认拒单','EX-DEMO-04','免疫豆状态','暂扣 680 豆','已释放 680 豆'],
    ['订单','导出兑换订单','迈戈订单','导出笔数','','12 笔']
  ];
  return entries.reverse().map(([category,action,target,label,before,after,actor],i)=>({
    id:'DEMO-LOG-'+(entries.length-i),isSample:true,actor:actor||'演示运营员',
    createdAt:new Date(now-(i+1)*7*60000).toISOString(),category,action,target,
    summary:action,changes:[{label,before,after}]
  }));
}

export function recordOperation(prev,next,a,result){
  const changes=[];
  const value=v=>v==null?'':String(v);
  function change(label,before,after){
    if(value(before)!==value(after))changes.push({label,before:value(before),after:value(after)});
  }
  function log(category,action,target,summary=action){
    if(!changes.length)return;
    const callback=['channel.refresh','after.channelApprove','after.channelReject','after.channelRefund','order.deliver'].includes(type);
    const user=['order.create','coupon.claim','order.cancel','order.receive','after.cancel','after.return','after.create'].includes(type);
    const actor=type==='order.autoReceive'?'商城系统':user?'用户 UID '+next.uid:callback?providerName(route)+'接口（模拟）':'商城运营（演示）';
    next.auditLog.unshift({id:crypto.randomUUID(),createdAt:new Date().toISOString(),
      actor,category,action,target,summary,changes});
  }
  const {type}=a;
  const route=find(next.orders,a.orderId||find(next.aftersales,a.afterId)?.orderId)?.fulfillment;
  if(type==='provider.toggle'){
    change('新兑换',a.enabled?'暂停':'开放',a.enabled?'开放':'暂停');
    return log('渠道管理',a.enabled?'恢复兑换':'暂停兑换',providerName(a.providerId));
  }
  if(type==='product.batch'){
    for(const productId of a.productIds){
      const state=s=>find(s.products,productId).skus.map(k=>k.id+' '+(k.removedAt?'已移除':k.onSale?'上架':'下架')).join('、');
      change(productId,state(prev),state(next));
    }
    return log(a.operation==='remove'?'商品':'上下架',{publish:'批量上架',unpublish:'批量下架',remove:'批量移除'}[a.operation],providerName(a.providerId)+' · '+result.count+' 款');
  }
  if(type==='coupon.claim'){
    const ticket=find(next.tickets,result.id);
    change('领取券号','',ticket.id);
    return log('优惠券','领取优惠券',find(next.batches,ticket.batchId).name+' · '+ticket.id);
  }
  if(type.startsWith('flash.')||type.startsWith('coupon.')){
    const flash=type.startsWith('flash.'),list=flash?'flashes':'batches';
    const old=find(prev[list],result.id),item=find(next[list],result.id);
    const category=flash?'秒杀活动':'优惠券';
    const operation={'coupon.add':'追加发券','coupon.stop':'停止发券','flash.end':'提前结束秒杀'}[type]||
      ((item.published&&!old?.published?'发布':old?'编辑':'创建')+category);
    for(const [key,title] of Object.entries({name:'名称',published:'发布',start:'开始',end:'结束',endedAt:'提前结束',
      stoppedAt:'停止领取',quantity:'发行总量',perUser:'每人限领',threshold:'使用门槛',amount:'减免豆数',
      rate:'折扣',cap:'优惠上限',claimStart:'领取开始',claimEnd:'领取结束',useStart:'使用开始',useEnd:'使用结束',revision:'版本'}))
      change(title,old?.[key],item[key]);
    if(flash){
      const describe=i=>i&&[i.price+' 豆','总量 '+(i.limit??'不限'),i.maxOrders+' 次',i.maxQty+' 件'].join(' · ');
      for(const sku of new Set([...(old?.items||[]),...item.items].map(i=>i.skuId)))
        change(sku,describe(old?.items.find(i=>i.skuId===sku)),describe(item.items.find(i=>i.skuId===sku)));
    }
    return log(category,operation,item.name+' · '+item.id);
  }
  if(['order.create','order.resolve','order.cancel'].includes(type)){
    const o=find(next.orders,result.id),previous=find(prev.orders,o.id);
    if(o.payment!==previous?.payment&&(o.couponId||o.flashIds?.length)){
      const label=o.couponId?'优惠券':'秒杀资格';
      const action={held:'锁定',checking:'锁定',paid:'核销',released:'释放'}[o.payment]+label;
      const changes=[{label,before:['held','checking'].includes(previous?.payment)?'已锁定':'',after:action},
        {label:'优惠豆数',before:'',after:String(o.flashDiscount+o.couponDiscount)}];
      next.auditLog.unshift({id:crypto.randomUUID(),createdAt:new Date().toISOString(),category:'营销',
        actor:type==='order.resolve'?'商城运营（演示）':'用户 UID '+o.uid,action,summary:action,
        target:o.id+' · '+(o.couponId||o.flashIds.join('、')),changes});
    }
  }
  if(['order.receive','order.autoReceive','order.cancel'].includes(type)){
    const o=find(next.orders,a.orderId),old=find(prev.orders,o.id);
    change('订单状态',status[old.status],status[o.status]);
    change('库存状态',status[old.stockStatus],status[o.stockStatus]);
    change('免疫豆状态',status[old.payment],status[o.payment]);
    for(const id of result.closedAfterIds||[]){
      const r=find(next.aftersales,id);
      change('关联售后 '+id,status[find(prev.aftersales,id).status],status[r.status]+' · '+r.closeReason);
    }
    const title=type==='order.cancel'?'取消兑换并释放暂扣':type==='order.autoReceive'?'发货满 7 天自动收货':
      result.closedAfterIds?.length?'确认收货并关闭售后':'用户确认收货';
    return log('订单',title,[o.id,...(result.closedAfterIds||[])].join(' · '));
  }
  if(['after.create','after.cancel','after.return'].includes(type)){
    const r=find(next.aftersales,result.id),old=find(prev.aftersales,r.id);
    change('售后状态',status[old?.status],type==='after.cancel'?'已撤销':status[r.status]);
    return log('售后',{'after.create':'发起售后','after.cancel':'撤销售后','after.return':'提交寄回物流'}[type],r.orderId+' · '+r.id);
  }
  if(type==='order.export'){
    change('订单数量','',result.count);
    change('平台订单号','',a.orderIds.join('、'));
    return log('订单','导出兑换订单','订单列表','导出 '+result.count+' 笔订单');
  }
  if(type==='product.remove'){
    const p=find(next.products,a.productId);
    change('商城商品库','已选入','已移除');
    change('移除时间','',p.removedAt);
    return log('商品','移除'+providerName(p.providerId)+'商品',p.name+' · '+p.id);
  }
  if(type==='pricing.publish'||type==='settings.update'){
    const old=prev.settings,current=next.settings;
    change('每元免疫豆',old.ratio,current.ratio);
    change('全站加价',rule(old.globalRule),rule(current.globalRule));
    for(const c of next.dictionary.category)
      change(c.name+'加价',rule(old.categoryRules[c.id]),rule(current.categoryRules[c.id]));
    const before=new Map(prev.products.flatMap(p=>p.skus.map(sk=>[sk.id,sk])));
    for(const p of next.products)for(const sk of p.skus){
      if(sk.removedAt)continue;
      const oldSku=before.get(sk.id);
      const label=p.name+' · '+sk.variant+' · '+sk.id;
      change(label+' 加价',rule(oldSku.rule),rule(sk.rule));
      change(label+' 售价',price(oldSku.salePrice),price(sk.salePrice));
      change(label+' 免疫豆',oldSku.price,sk.price);
    }
    return log('调价','发布定价规则','商城定价','发布定价规则 · 每元 '+current.ratio+' 豆');
  }
  if(['product.save','product.update','sku.update'].includes(type)){
    const id=a.productId||result.id,p=find(next.products,id),old=find(prev.products,id);
    for(const [key,label] of Object.entries({name:'商品名称',brand:'品牌',category:'经营类目',productType:'商品类型',
      subtitle:'副标题',description:'商品详情',sort:'排序'}))change(label,old?.[key],p[key]);
    if(old?.image!==p.image)change('商品主图',old?'原图':'','新图');
    let pricing=false,listing=false;
    for(const sk of p.skus){
      const original=old&&find(old.skus,sk.id);
      const label=sk.variant+' · '+sk.id+' ';
      change(label+'规格',original?.variant,sk.variant);
      change(label+'库存',original?.stock,sk.stock);
      change(label+'起订量',original?.minQty,sk.minQty);
      const count=changes.length;
      change(label+'基价',price(original?.pricingBase),price(sk.pricingBase));
      change(label+'自定义基价',price(original?.baseOverride),price(sk.baseOverride));
      change(label+'加价',original?rule(original.rule):'',rule(sk.rule));
      change(label+'人民币售价',price(original?.salePrice),price(sk.salePrice));
      change(label+'免疫豆',original?.price,sk.price);
      if(original&&changes.length>count)pricing=true;
      change(label+'上架设置',original?(original.onSale?'上架':'下架'):'',sk.onSale?'上架':'下架');
      if(original&&original.onSale!==sk.onSale)listing=true;
    }
    for(const removed of old?.skus||[])if(!find(p.skus,removed.id))change('移除规格 '+removed.id,removed.variant,'');
    const action=type==='product.update'&&'onSale' in a.changes?(a.changes.onSale?'整款上架':'整款下架'):
      !old?'新增自营商品':[pricing?'规格调价':'',listing?'调整上下架':''].filter(Boolean).join('、')||'编辑商品';
    return log(pricing?'调价':listing?'上下架':'商品',action,p.name+' · '+id);
  }
  if(type==='product.import'||type==='product.importBatch'){
    for(const p of next.products)for(const sk of p.skus){
      const old=find(find(prev.products,p.id)?.skus||[],sk.id);
      if(!old||old.removedAt&&!sk.removedAt)change(p.name+' · '+sk.id,old?'已移除':'未选入',sk.onSale?'已上架':'已入库');
    }
    const target=next.products.find(p=>p.skus.some(k=>a.skuIds?.includes(k.id))||a.offerId&&p.offerId===a.offerId);
    const source=providerName(target?.providerId);
    return log('商品',source+'选品',source+'商品库','导入 '+changes.length+' 个规格');
  }
  if(type==='channel.sync'){
    const sku=s=>s.products.flatMap(p=>p.skus).find(k=>k.id===a.skuId)||s.channelChanges[a.skuId]||{};
    const x=sku(prev),y=sku(next);
    change('渠道基价',price(x.basePrice),price(y.basePrice));
    change('免疫豆',x.price,y.price);
    change('可用库存',x.stock,y.stock);
    change('渠道状态',x.channelOnSale==null?'':x.channelOnSale?'在售':'停售',y.channelOnSale==null?'':y.channelOnSale?'在售':'停售');
    return log('渠道同步','同步渠道规格',a.skuId);
  }
  if(type==='group.save'||type==='group.delete'||type.startsWith('dictionary.')){
    const group=type.startsWith('group.'),bucket=s=>group?s.groups:s.dictionary[a.kind];
    const old=find(bucket(prev),result.id),current=find(bucket(next),result.id);
    const label=group?'首页分组':a.kind==='category'?'经营类目':'商品类型';
    for(const [key,title] of Object.entries({name:'名称',type:'分组类型',subtype:'交付模板',sort:'排序',categories:'类目',
      skuIds:'指定规格',icon:'默认图标'}))change(title,old?.[key],current?.[key]);
    change('状态',old?(old.enabled?'启用':'停用'):'',current?(current.enabled?'启用':'停用'):'');
    if(old?.iconImage!==current?.iconImage)change('自定义图标',old?.iconImage?'旧图片':'',current?.iconImage?'新图片':'');
    return log(label,(!old?'新增':!current?'删除':'编辑')+label,(current||old).name+' · '+result.id);
  }
  if(type==='channel.mode'){
    change('下一笔订单',modes[prev.channelMode],modes[next.channelMode]);
    return log('渠道模拟','切换下单场景','渠道订单');
  }
  if(['after.approve','after.reject','after.refund','after.channelRefund','after.channelApprove','after.channelReject','after.note'].includes(type)){
    const old=find(prev.aftersales,a.afterId),r=find(next.aftersales,a.afterId);
    change('售后状态',status[old.status],status[r.status]);
    change('处理备注',old.note,r.note);
    change('退款编号',old.refundId||old.pendingRefundId,r.refundId||r.pendingRefundId);
    change('核对结果',old.refundIssue,r.refundIssue);
    change('累计退豆',find(prev.orders,r.orderId).refunded,find(next.orders,r.orderId).refunded);
    const refund=['after.refund','after.channelRefund'].includes(type);
    const action=type==='after.note'?'更新处理备注':r.refundIssue?'退款待核对':refund?'确认退款 · '+r.amount+' 豆':r.status==='rejected'?'驳回售后':'审核通过';
    return log(refund?'退款':'售后',action,r.orderId+' · '+r.id);
  }
  if(['order.ship','channel.refresh','order.deliver','order.resolve'].includes(type)){
    const old=find(prev.orders,a.orderId),o=find(next.orders,a.orderId);
    change('订单状态',status[old.status],status[o.status]);
    change('免疫豆状态',status[old.payment],status[o.payment]);
    change('渠道单号',old.channelId,o.channelId);
    change('库存状态',status[old.stockStatus],status[o.stockStatus]);
    change('物流单号',old.shipment?.tracking,o.shipment?.tracking);
    change('免疫豆暂扣余额',prev.held,next.held);
    change('累计退豆',old.refunded,o.refunded);
    if(old.timeline.length!==o.timeline.length)change('处理结果','',o.timeline.at(-1).title);
    const refunded=o.refunded!==old.refunded;
    const action=refunded?'充值退豆':type==='order.resolve'?'查原单 · '+status[o.status]:
      type==='order.deliver'?'更新充值结果':type==='order.ship'?'自营发货':providerName(route)+'物流同步';
    log(refunded?'退款':'履约',action,o.id);
  }
}
