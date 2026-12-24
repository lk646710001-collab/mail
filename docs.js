import {marked} from './vendor/marked.js?v=3.4.0';
import {icon,esc} from './shared.js?v=3.4.0';
import {isStatic} from './deployment.js?v=3.4.0';
import {sequenceFigure} from './sequence.js?v=3.4.0';

const technical = new URLSearchParams(location.search).get('view') === 'technical';
const view = technical ? 'technical' : 'product';
const title = technical ? '技术设计方案' : '产品设计方案';
document.querySelector('#title').textContent=title;
document.title=title+' · 听听专家说商城';
document.querySelector('[data-view="'+view+'"]').setAttribute('aria-current','page');
document.querySelector('.brand-symbol').innerHTML=icon('audio-lines');
if (isStatic) document.querySelector('#environment-label').textContent='静态演示';

const fulfillment = `
| 活动与用券 | 在[秒杀活动](admin.html#flash)或[优惠券管理](admin.html#coupons)配置活动。H5 提供[限时秒杀](shop.html#flash)、[领券中心](shop.html#coupons)和[我的优惠券](shop.html#my-coupons)。报价与退款规则见第 14 节。 |
| 商品编码 | 编辑页核对平台 SPU 和 SKU，迈戈选品同时保留外部编码。重新选入时恢复映射。 |
| 兑换库存 | 下单先暂扣库存。自营扣豆成功后实扣库存。迈戈订单未决时保留占用，成功转实扣，确认取消或拒单后释放。 |
| 物流和售后 | 后台按履约方核对，迈戈售后只读。H5 展示统一进度。自营发货满七天自动收货，未结售后暂停。主动收货时的售后处理见第 5.2 节。 |
| 订单示例 | 后台和 H5 均提供八种状态的只读订单示例。示例不参与账务和库存计算。 |
| 核对与导出 | 按平台单号、渠道单号或 UID 查订单，导出筛选结果。按日期、UID 和类型核对明细及平台收支。 |
| 正式系统 | 需对接用户中心、账本和迈戈。实时同步、原子占库、回调补查与收货并发见第 8.6 至 8.8 节。第 10 节给出验收方法。 |`;
const demo = isStatic ? {
  id:'demo', title:'静态演示实现',
  body:'工作台、H5 商城、运营后台和方案页均由静态文件提供。演示使用模拟商品、账户和历史订单。\n\n| 模块 | 本次实现 |\n|---|---|\n| 数据存储 | 浏览器通过 IndexedDB 保存本次演示的商品、订单、免疫豆流水和售后记录，刷新页面后可继续操作。清除此站点的浏览器数据会重置演示进度。 |\n| 订单联动 | 在同一浏览器的同一用户配置中，从工作台分别打开 H5 和后台，可以观察下单、发货和退豆的更新。不同浏览器、设备和独立隐私会话各自使用模拟账户。 |' + fulfillment
} : {
  id:'demo', title:'本地演示实现',
  body:'移动商城与运营后台使用原生 JavaScript、HTML 和 CSS，由同一个 Node.js 服务提供页面、模拟交易和实时更新。演示账户及历史订单均由本地种子数据生成。\n\n| 模块 | 本次实现 |\n|---|---|\n| 入口 | 工作台、移动 H5、运营后台和本方案阅读页 |\n| 本地接口 | GET /api/state 读取演示状态，POST /api/action 执行交易。GET /api/events 推送变更版本，各端重新获取最新状态 |\n| 存储与交易 | 服务端校验余额与成交价，保存订单行快照、免疫豆流水及售后状态。单进程写入临时文件后原子替换存档；提交意图重复到达时返回原结果 |' + fulfillment
};
const diagram=`<figure class="system-map">
  <div>专家说移动商城 · 运营后台</div><span aria-hidden="true">↓</span>
  <div><b>专家说商城服务</b><small>商品与报价、秒杀与用券、订单、库存与发货、售后</small></div>
  <span aria-hidden="true">↓</span>
  <div class="map-pair">
    <div><b>专家说用户中心</b><small>登录与业务认证</small></div>
    <div><b>专家说免疫豆账本</b><small>直接扣豆、暂扣、确认、释放、退豆</small></div>
    <div><b>渠道适配器</b><small>迈戈库存与价格同步</small><small>下单、物流查询、售后回传</small></div>
  </div>
  <figcaption>统一暂扣库存，兑换成功转实扣，未成交取消或明确失败后释放。自营直接扣豆，迈戈先暂扣豆数，未决按原单查证。</figcaption>
</figure>`;

async function read() {
  const res=await fetch('/mail/plan.md?v=3.4.0');
  if(!res.ok) throw new Error('方案暂时无法读取，请刷新重试。');
  const raw=await res.text();
  const all=[...raw.matchAll(/^## (\d+)\. (.+)$/gm)];
  const chapters=all.map((m,i)=>({id:'s'+m[1],n:Number(m[1]),title:m[2],body:raw.slice(m.index+m[0].length,all[i+1]?.index??raw.length).trim()}));
  const keep=technical?[1,3,4,5,6,7,8,9,10,11,12,13,14]:[1,2,3,4,5,6,7,9,10,11,12,13,14];
  const selected=chapters.filter(s=>keep.includes(s.n));
  if (technical) selected.splice(1,0,demo);
  document.querySelector('#contents').innerHTML=selected.map(s=>'<a href="#'+s.id+'">'+esc(s.title)+'</a>').join('');
  const draw=s=>{
    const host=document.createElement('div');
    host.innerHTML=marked.parse(s.body);
    for (const heading of host.querySelectorAll('h3')) {
      const number=heading.textContent.match(/^(\d+)\.(\d+)\s/);
      if(number) heading.id='s'+number[1]+'-'+number[2];
    }
    host.querySelectorAll('pre > code.language-mermaid').forEach((code,i)=>{
      const pre=code.parentElement;
      if (/^sequenceDiagram\b/.test(code.textContent.trim())) {
        const heading=pre.previousElementSibling;
        const name=heading?.matches('h3') ? heading.textContent : '系统交互时序图';
        if (heading?.matches('h3')) heading.remove();
        pre.outerHTML=sequenceFigure(code.textContent,s.id+'-diagram-'+i,name);
      } else {
        pre.outerHTML=diagram;
      }
    });
    host.querySelectorAll('#s5-1 + p + table, #s5-2 + table, #s14-1 + p + table, #s14-3 + table, #s8-9 + p + table').forEach(table=>{
      table.classList.add('state-transitions');
      const labels=[...table.tHead.rows[0].cells].map(th=>th.textContent);
      for (const row of table.tBodies[0].rows) {
        for (const cell of row.cells) cell.dataset.label=labels[cell.cellIndex];
      }
    });
    host.querySelectorAll('table').forEach(table=>{
      const wrap=document.createElement('div');wrap.className='table-scroll';wrap.tabIndex=0;
      table.replaceWith(wrap);wrap.append(table);
    });
    return host.innerHTML;
  };
  document.querySelector('#chapters').innerHTML=selected.map(s=>'<section id="'+s.id+'"><h2>'+esc(s.title)+'</h2>'+draw(s)+'</section>').join('');
  const anchors=[...document.querySelectorAll('#contents a')];
  const follow=()=>{const sections=[...document.querySelectorAll('#chapters section')];const active=sections.filter(s=>s.getBoundingClientRect().top<120).at(-1)||sections[0];for(const a of anchors) a.classList.toggle('current',a.hash==='#'+active.id);};
  window.addEventListener('scroll',follow,{passive:true});
  if(location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  follow();
}
read().catch(error=>{document.querySelector('#chapters').textContent=error.message;});

const zoom=document.querySelector('#diagram-modal');
const canvas=zoom.querySelector('.diagram-canvas');
function setZoom(scale) {
  const image=canvas.querySelector('img');
  image.style.width=scale==='fit'?'100%':scale+'px';
  zoom.querySelectorAll('[data-zoom]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.zoom===scale)));
}
document.querySelector('#chapters').addEventListener('click',event=>{
  const figure=event.target.closest('[data-sequence]');
  if (!figure || !event.target.closest('button')) return;
  const svg=figure.querySelector('svg');
  zoom.querySelector('h2').textContent=svg.querySelector('title').textContent;
  const image=new Image();image.alt=svg.querySelector('title').textContent;
  image.src=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
  canvas.replaceChildren(image);zoom.showModal();setZoom('1010');
});
zoom.addEventListener('click',event=>{if(event.target.dataset.zoom)setZoom(event.target.dataset.zoom);});
zoom.addEventListener('close',()=>{const img=canvas.querySelector('img');if(img)URL.revokeObjectURL(img.src);canvas.replaceChildren();});
