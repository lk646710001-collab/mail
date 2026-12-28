import {marked} from './vendor/marked.js?v=4.0.0';
import {icon,esc} from './ui.js?v=4.0.0';
import {isStatic} from './deployment.js?v=4.0.0';
import {sequenceFigure} from './sequence.js?v=4.0.0';
import {edition,editionNames,withEdition} from './edition.js?v=4.0.0';

const technical = new URLSearchParams(location.search).get('view') === 'technical';
const view = technical ? 'technical' : 'product';
const editionTitle=edition.toUpperCase()+' '+editionNames[edition];
const planTitle=technical?'技术设计方案':'产品设计方案';
const pageTitle=editionTitle+' · '+planTitle;
const select=document.querySelector('#doc-edition');
for(const [key,label] of Object.entries(editionNames)){
  select.add(new Option(key.toUpperCase()+' '+label,key,false,key===edition));
}
select.addEventListener('change',()=>{location.href=withEdition('?view='+view,select.value);});
for(const link of document.querySelectorAll('.site-header a, .reader-tabs [data-view]')){
  link.href=withEdition(link.getAttribute('href'));
}
document.querySelector('#title').innerHTML='<span>'+esc(editionTitle)+'</span> <span>'+planTitle+'</span>';
document.title=pageTitle+' · 听听专家说商城';
document.querySelector('[data-view="'+view+'"]').setAttribute('aria-current','page');
document.querySelector('.brand-symbol').innerHTML=icon('audio-lines');
if (isStatic) document.querySelector('#environment-label').textContent='静态演示';

const file=new URL('plan-'+edition+'-'+view+'.md',import.meta.url);
file.search=new URL(import.meta.url).search;
const download=document.querySelector('.source-download');
download.href=file.href;
download.download='专家说 '+pageTitle+'.md';
download.insertAdjacentHTML('afterbegin',icon('file-text',17));

function shortcut(label,href){
  const link=document.createElement('a');
  link.textContent=label;
  link.href=href.startsWith('#')?href:withEdition(href);
  document.querySelector('#docmeta').append(link);
}
if(edition==='v1')shortcut('研发任务清单',technical?'#tasks':'?view=technical#tasks');
if(technical)shortcut('交易时序图','#diagrams');
shortcut('验收清单','#acceptance');
shortcut('移动端商城','shop.html'+(edition==='v1'?'#beans':'#home'));
shortcut('运营后台','admin.html');

function renderBody(section){
  const host=document.createElement('div');
  host.innerHTML=marked.parse(section.body);
  for (const heading of host.querySelectorAll('h3')) {
    const number=heading.textContent.match(/^(\d+)\.(\d+)\s/);
    if(number)heading.id='s'+number[1]+'-'+number[2];
  }
  host.querySelectorAll('pre > code.language-mermaid').forEach((code,i)=>{
    const pre=code.parentElement;
    const heading=pre.previousElementSibling;
    const name=heading?.matches('h3')?heading.textContent:'系统交互时序图';
    if(heading?.matches('h3'))heading.remove();
    pre.outerHTML=sequenceFigure(code.textContent,section.id+'-diagram-'+i,name);
  });
  host.querySelectorAll('table').forEach(table=>{
    table.classList.add('state-transitions');
    const labels=[...table.tHead.rows[0].cells].map(th=>th.textContent);
    for (const row of table.tBodies[0].rows) {
      for (const cell of row.cells)cell.dataset.label=labels[cell.cellIndex];
    }
    const wrap=document.createElement('div');
    wrap.className='table-scroll';
    table.replaceWith(wrap);
    wrap.append(table);
  });
  return host.innerHTML;
}

async function read(){
  const res=await fetch(file);
  if(!res.ok)throw new Error('方案暂时无法读取，请刷新重试。');
  const raw=await res.text();
  const all=[...raw.matchAll(/^## (\d+)\. (.+)$/gm)];
  if(!all.length)throw new Error('未找到方案章节，请刷新重试。');
  const anchorNames=new Map([['研发任务拆分清单','tasks'],['验收清单','acceptance'],['交易时序图','diagrams']]);
  const chapters=all.map((m,i)=>({
    id:'s'+m[1],target:anchorNames.get(m[2])||'s'+m[1],n:m[1],title:m[2],
    body:raw.slice(m.index+m[0].length,all[i+1]?.index??raw.length).trim()
  }));
  document.querySelector('#contents').innerHTML=chapters.map(s=>'<a href="#'+s.target+'"><span>'+s.n.padStart(2,'0')+'</span>'+esc(s.title)+'</a>').join('');
  document.querySelector('#chapters').innerHTML=chapters.map(s=>'<section id="'+s.id+'"><h2'+(s.target===s.id?'':' id="'+s.target+'"')+'>'+s.n+'. '+esc(s.title)+'</h2>'+renderBody(s)+'</section>').join('');
  const anchors=[...document.querySelectorAll('#contents a')];
  const sections=[...document.querySelectorAll('#chapters section')];
  const follow=()=>{
    const visible=sections.findLastIndex(s=>s.getBoundingClientRect().top<120);
    anchors.forEach((a,i)=>a.classList.toggle('current',i===Math.max(0,visible)));
  };
  window.addEventListener('scroll',follow,{passive:true});
  if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();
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
