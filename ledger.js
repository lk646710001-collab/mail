export function walletEntries({ledger,orders,aftersales,uid}) {
  const byId=new Map(orders.filter(o=>o.uid===uid).map(o=>[o.id,o]));
  const refunds=new Map(aftersales.map(r=>[r.id,r]));
  return ledger.filter(l=>l.uid===uid && l.orderId &&
    ((l.kind==='debit'&&l.amount<0)||(l.kind==='refund'&&l.amount>0))).map(l=>{
    const items=byId.get(l.orderId)?.items||[];
    const after=refunds.get(l.afterId);
    const lines=after?.items?.length?items.filter(i=>after.items.some(a=>
      a.skuId ? a.skuId===i.skuId : a.productId===i.productId&&a.variant===i.variant)):items;
    const name=lines[0]?.name;
    const title=l.kind==='refund'?'退豆到账':'兑换成功';
    return {title:name?title+' · '+name+(lines.length>1?'等':''):title,createdAt:l.createdAt,amount:l.amount};
  });
}

// The wallet has already changed at hold time, so the final debit may have a zero delta.
export function ledgerSummary(rows) {
  let income=0, expense=0, debits=0, refunds=0;
  for (const entry of rows) {
    if (entry.kind==='debit') {
      income-=entry.amount;
      debits++;
    } else if (entry.kind==='refund') {
      expense+=entry.amount;
      refunds++;
    }
  }
  return {income,expense,net:income-expense,debits,refunds};
}
