// Keep only business fields. Do not persist form payloads, addresses or image data.
const find=(rows,id)=>rows.find(row=>row.id===id);
const rule=r=>!r?'跟随上级':r.mode==='fixed'?'加 ¥'+r.value:'上浮 '+r.value+'%';
const price=n=>n==null?'':'¥'+n.toFixed(2);
const modes={success:'接单成功',timeout:'响应超时',failed:'明确拒单'};
const status={
  confirming:'待确认',failed:'下单失败',pending_ship:'待发货',shipped:'已发货',processing:'充值中',
  completed:'已完成',refunded:'已退豆',approved:'待退豆',requested:'待审核',rejected:'已拒绝',
  awaiting_return:'待寄回',returned:'已寄回',held:'已暂扣',paid:'已实扣',released:'已释放'
};

export function recordOperation(prev,next,a,result){
  const changes=[];
  const value=v=>v==null?'':String(v);
  function change(label,before,after){
    if(value(before)!==value(after))changes.push({label,before:value(before),after:value(after)});
  }
  function log(category,action,target,summary=action){
    if(!changes.length)return;
    next.auditLog.unshift({id:crypto.randomUUID(),createdAt:new Date().toISOString(),
      actor:'商城运营（演示）',category,action,target,summary,changes});
  }
  const {type}=a;
  if(type==='pricing.publish'||type==='settings.update'){
    const old=prev.settings,current=next.settings;
    change('每元免疫豆',old.ratio,current.ratio);
    change('全站加价',rule(old.globalRule),rule(current.globalRule));
    for(const c of next.dictionary.category)
      change(c.name+'加价',rule(old.categoryRules[c.id]),rule(current.categoryRules[c.id]));
    const before=new Map(prev.products.flatMap(p=>p.skus.map(sk=>[sk.id,sk])));
    for(const p of next.products)for(const sk of p.skus){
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
      if(!find(find(prev.products,p.id)?.skus||[],sk.id))change(p.name+' · '+sk.id,'未选入',sk.onSale?'已上架':'已入库');
    }
    return log('商品','迈戈选品','迈戈商品库','导入 '+changes.length+' 个规格');
  }
  if(type==='channel.sync'){
    const sku=s=>s.products.flatMap(p=>p.skus).find(k=>k.id===a.skuId)||s.channelChanges[a.skuId]||{};
    const x=sku(prev),y=sku(next);
    change('渠道基价',price(x.basePrice),price(y.basePrice));
    change('免疫豆',x.price,y.price);
    change('可用库存',x.stock,y.stock);
    change('渠道状态',x.channelOnSale==null?'':x.channelOnSale?'在售':'停售',y.channelOnSale==null?'':y.channelOnSale?'在售':'停售');
    return log('渠道同步','同步迈戈规格',a.skuId);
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
    return log('渠道模拟','切换下单场景','迈戈');
  }
  if(['after.approve','after.reject','after.refund','after.channelRefund'].includes(type)){
    const old=find(prev.aftersales,a.afterId),r=find(next.aftersales,a.afterId);
    change('售后状态',status[old.status],status[r.status]);
    change('退款编号',old.refundId||old.pendingRefundId,r.refundId||r.pendingRefundId);
    change('核对结果',old.refundIssue,r.refundIssue);
    change('累计退豆',find(prev.orders,r.orderId).refunded,find(next.orders,r.orderId).refunded);
    const action=r.refundIssue?'退款待核对':r.status==='refunded'?'确认退款 · '+r.amount+' 豆':type==='after.approve'?'审核通过':'驳回售后';
    return log(type==='after.approve'||type==='after.reject'?'售后':'退款',action,r.orderId+' · '+r.id);
  }
  if(['order.ship','order.channelShip','order.deliver','order.resolve'].includes(type)){
    const old=find(prev.orders,a.orderId),o=find(next.orders,a.orderId);
    change('订单状态',status[old.status],status[o.status]);
    change('免疫豆状态',status[old.payment],status[o.payment]);
    change('渠道单号',old.channelId,o.channelId);
    change('免疫豆暂扣余额',prev.held,next.held);
    change('累计退豆',old.refunded,o.refunded);
    if(old.timeline.length!==o.timeline.length)change('处理结果','',o.timeline.at(-1).title);
    const refunded=o.refunded!==old.refunded;
    const action=refunded?'充值退豆':type==='order.resolve'?'查原单 · '+status[o.status]:
      type==='order.deliver'?'更新充值结果':type==='order.ship'?'自营发货':'迈戈发货回传';
    log(refunded?'退款':'履约',action,o.id);
  }
}
