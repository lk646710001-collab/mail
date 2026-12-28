import {esc} from './ui.js?v=4.0.0';

// Render the participant, message and alt fragments used by the documented
// Mermaid sequence diagrams without loading an external diagram service.
export function sequenceFigure(source, key, title) {
  const rows=source.trim().split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const actors=new Map();
  const fragments=[];
  const frames=[];
  const marks=[];
  const width=1010, left=124, spacing=254;
  let y=90;
  for (const row of rows) {
    const actor=row.match(/^participant (\w+) as (.+)$/);
    if (actor) {
      actors.set(actor[1],{name:actor[2], x:left+actors.size*spacing});
      continue;
    }
    const branch=row.match(/^(alt|else) (.+)$/);
    if (branch) {
      if (branch[1]==='alt') fragments.push(y-8);
      const inset=15*fragments.length;
      marks.push('<rect x="'+inset+'" y="'+(y-8)+'" width="'+(width-2*inset)+'" height="27" fill="#eaf4ee"/><text x="'+(inset+14)+'" y="'+(y+10)+'" fill="#256247" font-size="13">'+esc(branch[1]+'   '+branch[2])+'</text>');
      y+=44;
      continue;
    }
    if (row==='end') {
      const inset=15*fragments.length;
      const start=fragments.pop();
      if (start!==undefined) frames.push('<rect x="'+inset+'" y="'+start+'" width="'+(width-2*inset)+'" height="'+(y-start-9)+'" fill="none" stroke="#afc9ba"/>');
      y+=7; continue;
    }
    const msg=row.match(/^(\w+)(--?>>)(\w+):\s*(.+)$/);
    if (!msg || !actors.has(msg[1]) || !actors.has(msg[3])) continue;
    const from=actors.get(msg[1]).x, to=actors.get(msg[3]).x;
    const lines=msg[4].match(Math.abs(to-from)===spacing ? /.{1,16}/gu : /.{1,30}/gu)||[];
    for (const line of lines) {
      marks.push('<text x="'+(from+to)/2+'" y="'+y+'" text-anchor="middle" paint-order="stroke" stroke="white" stroke-width="5" stroke-linejoin="round" fill="#243b31" font-size="14">'+esc(line)+'</text>');
      y+=18;
    }
    const end=to+(from<to?-4:4);
    marks.push('<path d="M '+from+' '+(y-8)+' H '+end+'" stroke="#3d7059" stroke-width="1.5" '+(msg[2]==='-->>'?'stroke-dasharray="6 3" ':'')+'marker-end="url(#'+key+'-tip)"/>');
    y+=25;
  }
  const height=y+10;
  const columns=[...actors.values()].map(a=>'<path d="M '+a.x+' 51 V '+(height-8)+'" stroke="#a5b9ad" stroke-dasharray="4 5"/><rect x="'+(a.x-91)+'" y="9" width="182" height="42" rx="6" fill="#e9f4ee" stroke="#b3cbbd"/><text x="'+a.x+'" y="35" text-anchor="middle" font-size="16" font-weight="600" fill="#174d35">'+esc(a.name)+'</text>').join('');
  const names=[...actors.values()].map(a=>a.name).join('、');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+height+'" role="img" aria-labelledby="'+key+'-title '+key+'-desc"><title id="'+key+'-title">'+esc(title)+'</title><desc id="'+key+'-desc">'+esc(names)+'之间的调用、返回和异常分支，按时间从上至下阅读。</desc><defs><marker id="'+key+'-tip" markerWidth="8" markerHeight="7" refX="7" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7" fill="none" stroke="#3d7059"/></marker></defs>'+columns+frames.join('')+marks.join('')+'</svg>';
  return '<figure class="sequence-figure" data-sequence><figcaption><b>'+esc(title)+'</b><button type="button" data-zoom-diagram>放大查看</button></figcaption>'+svg+'</figure>';
}
