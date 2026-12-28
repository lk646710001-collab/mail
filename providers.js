// Only the adapter owns the simulated external order numbers and callbacks.
function adapter(id,name,prefix,capabilities){
  return {
    info:{id,name,capabilities,enabled:true},
    list:pool=>pool.filter(p=>p.providerId===id),
    matches:(pool,p,sk)=>pool.some(offer=>offer.providerId===id&&offer.productId===p.id&&offer.offerId===p.channelSpuId&&
      offer.skus.some(k=>k.id===sk.id&&k.channelSkuId===sk.channelSkuId)),
    submit:order=>prefix+order.id.slice(2),
    afterId:request=>prefix+'-AS-'+request.id,
    refundId:request=>prefix+'-RF-'+request.id,
    tracking:(o,now)=>{
      const time=new Date(now).toISOString();
      if(o.status==='pending_ship'&&now-Date.parse(o.updatedAt)>=30000){
        const carrier=id==='partner'?'中通快递':'顺丰速运';
        return {carrier,tracking:(id==='partner'?'ZT':'SF')+o.channelId.slice(2),updatedAt:time,
          events:[{time,title:carrier+'已揽收，包裹从'+name+'仓库发出'}]};
      }
      const previous=o.shipment;
      if(o.status!=='shipped'||!previous||now-Date.parse(previous.updatedAt)<12000)return previous;
      const title=['已到达收件城市分拨中心','快递员正在派送'][previous.events.length-1];
      if(!title)return previous;
      return {...previous,updatedAt:time,events:[...previous.events,{title,time}]};
    }
  };
}
const adapters=[adapter('maige','迈戈','MG',['实物','卡券','直充']),adapter('partner','星选','XS',['实物'])];
export const providers=()=>adapters.map(item=>structuredClone(item.info));
export const provider=id=>adapters.find(item=>item.info.id===id);
export const providerName=id=>provider(id)?.info.name||'平台';
