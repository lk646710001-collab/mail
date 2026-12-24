import { connect, icon, esc } from './shared.js?v=3.4.0';
import { isStatic } from './deployment.js?v=3.4.0';

document.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
if (isStatic) {
  document.querySelector('#environment-label').textContent='静态演示';
  document.querySelector('#open-shop').textContent='打开 H5 商城 →';
}
const format = new Intl.NumberFormat('zh-CN');
const day = new Intl.DateTimeFormat('zh-CN', {year:'numeric',month:'long',day:'numeric',weekday:'long'});
document.querySelector('#today').innerHTML=icon('calendar-days',16)+' '+day.format(new Date());
let current, filter='all';

function paintMetrics(s) {
  const today = new Date().toLocaleDateString('zh-CN');
  const list = [
    ['在架商品',s.products.filter(p=>p.onSale).length,'款','package','mint','products?status=on'],
    ['今日兑换订单',s.orders.filter(o=>!['confirming','failed','cancelled'].includes(o.status)&&new Date(o.createdAt).toLocaleDateString('zh-CN')===today).length,'笔','shopping-bag','blue','orders'],
    ['待发货订单',s.orders.filter(o=>o.status==='pending_ship').length,'笔','truck','amber','orders?status=pending_ship'],
    ['待处理售后',s.aftersales.filter(a=>['requested','returned','approved'].includes(a.status)).length,'笔','rotate-ccw','violet','aftersales']
  ];
  document.querySelector('#metrics').innerHTML=list.map(([label,value,unit,glyph,color,link]) =>
    '<a href="/mail/admin.html#'+link+'" class="metric"><span class="metric-label">'+label+'</span><span class="metric-icon '+color+'">'+icon(glyph,20)+'</span><strong>'+format.format(value)+'</strong><small>'+unit+'</small></a>').join('');
}

function paintFeed() {
  if (!current) return;
  const events=[];
  for (const [type, records] of [['orders',current.orders],['aftersales',current.aftersales]]) {
    if (filter!=='all' && filter!==type) continue;
    for (const r of records) {
      const o=type==='orders'?r:current.orders.find(order=>order.id===r.orderId);
      for (const e of r.timeline || []) events.push({type,id:r.id,time:e.time,title:e.title,product:o?.items.find(i=>!r.productId||i.productId===r.productId)?.name||'兑换订单'});
    }
  }
  const rows=events.sort((a,b)=>new Date(b.time)-new Date(a.time)).slice(0,4);
  const timing=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
  document.querySelector('#feed').innerHTML=rows.length?rows.map(e=>'<a class="event-row" href="/mail/admin.html#'+e.type+'?focus='+encodeURIComponent(e.id)+'"><span class="event-icon '+(e.type==='orders'?'mint':'amber')+'">'+icon(e.type==='orders'?'shopping-bag':'rotate-ccw',18)+'</span><span class="event-text"><strong>'+esc(e.title)+'</strong><small>'+esc(e.product)+' · '+esc(e.id)+'</small></span><time>'+timing.format(new Date(e.time))+'</time></a>').join(''):'<p class="empty-feed">暂无动态</p>';
}
document.querySelector('.filters').addEventListener('click',e=>{
  const button=e.target.closest('button');
  if (!button) return;
  filter=button.dataset.filter;
  document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
  paintFeed();
});
connect(s=>{current=s;paintMetrics(s);paintFeed();document.querySelector('#error').hidden=true;}).catch(err=>{
  const el=document.querySelector('#error');el.textContent=err.message;el.hidden=false;
});

document.querySelector('#mobile-access').addEventListener('click',async()=>{
  const box=document.querySelector('#network-info');
  box.textContent='正在读取访问地址…';
  document.querySelector('#mobile-dialog').showModal();
  if (isStatic) {
    const url=new URL('./shop.html',import.meta.url).href;
    box.innerHTML='<p>手机商城地址</p><p><a id="shop-url" href="'+esc(url)+'">'+esc(url)+'</a></p><button type="button" class="phone-access" id="copy-shop-url">复制地址</button><p>不同设备各自保存演示数据。在同一浏览器的两个标签页打开商城与运营后台，可演示订单联动。</p>';
    const copy=box.querySelector('#copy-shop-url');
    copy.addEventListener('click',async()=>{
      try {
        await navigator.clipboard.writeText(url);
        copy.textContent='已复制地址';
      } catch {
        const range=document.createRange();
        range.selectNodeContents(box.querySelector('#shop-url'));
        const selection=window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        copy.textContent='地址已选中，可手动复制';
      }
    });
    return;
  }
  try {
    const response=await fetch('/api/network');
    if (!response.ok) throw new Error();
    const {urls}=await response.json();
    box.innerHTML=urls.length
      ? '<p>在同一 Wi-Fi 下，手机打开以下商城地址。电脑运营后台也请使用本工作台的入口。</p>'+urls.map(url=>'<p><a href="'+esc(url)+'/mail/shop.html">'+esc(url)+'/mail/shop.html</a></p>').join('')
      : '<p>当前工作台仅在本机开放。真机演示时，在项目目录运行 <code>npm run demo:lan</code>，手机与电脑连接同一 Wi-Fi，分别打开终端列出的手机商城与局域网工作台。</p><p>局域网演示使用独立存档。</p>';
  } catch {box.textContent='暂时无法读取局域网地址，请稍后重试。';}
});
