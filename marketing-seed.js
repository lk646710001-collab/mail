const day=86400000;
export function initMarketing(s,now=Date.now()){
  const at=d=>new Date(Math.floor((now+d*day)/60000)*60000).toISOString();
  const event=(productId,name,from,to,price,limit)=>{
    const p=s.products.find(row=>row.id===productId);
    const items=(p?.skus||[]).filter(sk=>!sk.removedAt&&sk.minQty===1)
      .map(sk=>({productId,skuId:sk.id,price,limit,maxOrders:1,maxQty:1}));
    return {id:'FS-DEMO-'+productId,name,cover:'',start:at(from),end:at(to),published:true,revision:1,items};
  };
  s.flashes??=[
    event('flask','随行保温杯限时抢兑',-1,2,880,30),
    event('lamp','阅读好物专场',1,4,980,20),
    event('backpack','轻装出行专场',-6,-3,1480,null)
  ].filter(a=>a.items.length);
  const base={quantity:500,perUser:1,claimStart:at(-1),claimEnd:at(14),useStart:at(-1),useEnd:at(30),
    revision:1,published:true};
  s.batches??=[
    {...base,id:'CP-DEMO-01',name:'全场满减券',kind:'fixed',threshold:1000,amount:200},
    {...base,id:'CP-DEMO-02',name:'全场八折券',kind:'percent',threshold:500,rate:8,cap:300}
  ];
  s.tickets??=[];
  s.participations??=[];
}
export function ticketExamples(s){
  const today=Math.floor((Date.now()+8*3600000)/day)*day-8*3600000;
  const coupon=(suffix,name,start,end,anchor=today)=>{
    const at=d=>new Date(anchor+d*day).toISOString();
    return {
      id:'TK-SAMPLE-'+suffix,batchId:'CP-SAMPLE-'+suffix,uid:s.uid,isSample:true,status:'unused',claimedAt:at(-5),
      batch:{id:'CP-SAMPLE-'+suffix,name,kind:'fixed',threshold:1000,amount:200,quantity:100,
        perUser:1,published:true,claimStart:at(-8),claimEnd:at(-4),useStart:at(start),useEnd:at(end)}
    };
  };
  return [
    {...coupon('01','全场满减券',-8,1,s.demoStartedAt),status:'used',orderId:'EX-SAMPLE-05',discount:200,
      usedAt:new Date(s.demoStartedAt-72*3600000).toISOString()},
    coupon('02','周末好物券',1,5),coupon('03','全场满减券',-8,-1)
  ];
}
