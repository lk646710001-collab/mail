import { esc, icon } from './shared.js?v=4.0.0';
import { skuQuote } from './catalog.js?v=4.0.0';

const money=n=>'¥'+n.toFixed(2);
const options=(items,current)=>items.map(([key,name])=>
  `<option value="${esc(key)}" ${current===key?'selected':''}>${esc(name)}</option>`).join('');
const numeric=(name,label,value,min,max,step=1,extra='')=>
  `<input type="number" name="${name}" aria-label="${label}" value="${esc(value??'')}" min="${min}" max="${max}" step="${step}" ${extra}>`;
const rowTemplate=()=>({variant:'',stock:0,minQty:1,onSale:false});

export function codePair(type,platform,channel,local=false,provider='渠道'){
  const code=(label,value)=>`<span>${label} ${type} <code>${esc(value)}</code></span>`;
  return `<div class="pe-codes">${code('平台',platform||'保存后生成')}${local?'':code(esc(provider),channel||'未匹配')}</div>`;
}

export async function readImage(file,limit=900){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024)
    throw new Error('请选择 10 MB 以内的 JPG、PNG 或 WebP 图片');
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,limit/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/webp',0.84);
}

export function productEditor({p,state,layer,open,footer,skuId}){
  const local=!p||p.productSource==='platform';
  const provider=state.providers?.find(row=>row.id===p?.providerId)?.name||'迈戈';
  const choices=kind=>state.dictionary[kind].filter(row=>row.enabled||row.id===p?.[kind+'Id']);
  const categories=choices('category').filter(c=>!local||c.id!=='virtual');
  const types=choices('productType').filter(t=>t.subtype===(p?.subtype||'physical'));
  const optionList=items=>items.map(row=>[row.id,row.name+(row.enabled?'':'（已停用）')]);
  const {ratio,categoryRules,globalRule}=state.settings;
  const ordered=new Set(state.orders.flatMap(o=>o.items.map(i=>i.skuId)));
  let image=p?.image||'/mail/assets/merch.webp';
  const skuRow=sk=>{
    const locked=sk.id&&ordered.has(sk.id);
    const ruleMode=sk.rule?.mode||'inherit';
    const value=local?sk.basePrice:sk.baseOverride;
    return `<div class="pe-sku" data-sku="${esc(sk.id||'')}">
      <div class="pe-spec">
        <label>规格名称${local?`<input name="variant" value="${esc(sk.variant)}" maxlength="64" placeholder="如 云雾白 · 500 mL" required>`:`<strong>${esc(sk.variant)}</strong>`}</label>
      </div>
      <label>计价基价（元）${numeric('base','计价基价（元）',value,0.01,1000000,0.01,local?'required':`placeholder="跟随 ${money(sk.basePrice)}"`)}
        ${local?'':`<small>渠道 ${money(sk.basePrice)} <button type="button" class="link" data-follow>跟随</button></small>`}</label>
      <label>可用库存${numeric('stock','可用库存',sk.stock,0,999999,1,local?'required':'readonly')}
        <small>暂扣 ${esc(sk.reservedStock||0)}</small></label>
      <label>起订量${numeric('minQty','起订量',sk.minQty,1,999,1,local?'required':'readonly')}</label>
      <div><label>规格加价<select name="mode">${options([['inherit','跟随规则'],['percent','百分比 %'],['fixed','固定金额 ¥']],ruleMode)}</select></label>
        ${numeric('amount','加价值',sk.rule?.value??0,0,10000,0.01,'required')}</div>
      <div class="pe-quote"><span>售价 / 免疫豆</span><output></output></div>
      <div class="pe-switch"><label><input type="checkbox" name="onSale" ${sk.onSale?'checked':''}>上架</label>
        ${local?`<button type="button" class="link" data-remove ${locked?'disabled title="已有订单，请下架保留"':''}>移除</button>`:''}</div>
      ${codePair('SKU',sk.platformSkuId,sk.channelSkuId,local,provider)}
      <small class="pe-reason c-warn" hidden></small>
    </div>`;
  };
  const skus=p?.skus||[{...rowTemplate(),variant:'默认规格'}];
  open(p?'编辑商品':'新增自营商品',`<form class="pe" data-cform="product">
    <div class="pe-title"><h3>基本信息</h3><span>${icon('truck',15)} ${local?'平台自营 · 平台发货':esc(provider)+'选品 · '+esc(provider)+'履约'}</span></div>
    ${codePair('SPU',p?.platformSpuId,p?.channelSpuId,local,provider)}
    <div class="pe-basic">
      <div class="pe-cover">
        <img alt="商品主图" src="${esc(image)}">
        <button type="button" class="link" data-cover>${icon('arrows-up-from-line',14)} 更换主图</button>
        <input type="file" accept="image/jpeg,image/png,image/webp" hidden>
      </div>
      <div class="catalog-fields">
        <label class="pe-name">商品名称<input name="name" required maxlength="60" placeholder="填写商城展示名称" value="${esc(p?.name||'')}"></label>
        <label>品牌<input name="brand" maxlength="30" value="${esc(p?.brand||'专家说')}"></label>
        <label>经营类目<select name="category" required>${options(optionList(categories),p?.categoryId)}</select></label>
        <label>商品类型<select name="productTypeId" required>${options(optionList(types),p?.productTypeId)}</select></label>
        <label>商品排序${numeric('sort','商品排序',p?.sort??10,0,99999,1,'required')}</label>
        <label class="pe-subtitle">副标题<input name="subtitle" maxlength="80" value="${esc(p?.subtitle||'')}" placeholder="商品卖点或简短说明"></label>
        <label class="pe-description">商品详情<textarea name="description" maxlength="1200" rows="2" placeholder="材质、用途或使用说明">${esc(p?.description||'')}</textarea></label>
      </div>
    </div>
    <div class="pe-title"><h3>规格与定价</h3>
      ${local?`<button type="button" data-add class="link">${icon('plus',15)} 添加规格</button>`:'<span>渠道同步规格与库存</span>'}
    </div>
    <div class="pe-rate">${icon('coins',17)}<span data-rule></span><span>1 元 = ${ratio} 免疫豆，单件向上取整</span></div>
    <div class="pe-rows">${skus.map(skuRow).join('')}</div>
    ${footer(p?'保存修改':'保存商品','<span class="pe-summary" aria-live="polite"></span>'+
      (local?'':'<button type="button" class="secondary c-remove" data-catalog="removeProduct" data-id="'+esc(p.id)+'">移除商品</button>'))}
  </form>`,true);
  const form=layer.querySelector('.pe');
  const fields=form.elements;
  const rows=()=>Array.from(form.querySelectorAll('.pe-sku'));
  const original=new Map(skus.filter(sk=>sk.id).map(sk=>[sk.id,sk]));
  function rowValue(row){
    const field=name=>row.querySelector('[name="'+name+'"]');
    const mode=field('mode').value;
    const base=field('base').value;
    const data={id:row.dataset.sku||undefined,onSale:field('onSale').checked,
      rule:mode==='inherit'?null:{mode,value:Number(field('amount').value)}};
    if(local)Object.assign(data,{variant:field('variant').value,basePrice:Number(base),
      stock:Number(field('stock').value),minQty:Number(field('minQty').value)});
    else data.baseOverride=base===''?null:Number(base);
    return data;
  }
  function preview(){
    const category=fields.category.value;
    const rule=categoryRules[category]||globalRule;
    const strategy=rule.mode==='fixed'?'每件加 '+money(rule.value):'上浮 '+rule.value+'%';
    form.querySelector('[data-rule]').textContent=(categoryRules[category]?'类目':'全站')+'规则 · '+strategy;
    let count=0;
    const list=rows();
    for(const row of list){
      const data=rowValue(row);
      const amount=row.querySelector('[name=amount]');
      amount.hidden=amount.disabled=!data.rule;
      const sk={freeShipping:true,...original.get(data.id),...data};
      const q=skuQuote(state,{...p,categoryId:category,kind:p?.kind||'physical',productSource:local?'platform':'channel'},sk);
      const valid=q.pricingBase>0&&q.price>0&&q.price<=10000000;
      row.querySelector('output').innerHTML=valid?`${money(q.salePrice)}<b>${q.price.toLocaleString('zh-CN')} 豆</b>`:'—';
      const warning=row.querySelector('.pe-reason');
      warning.hidden=q.eligible||(!data.onSale&&local);
      warning.textContent=q.reasons.join('、');
      if(data.onSale&&q.eligible)count++;
      const remove=row.querySelector('[data-remove]');
      if(remove)remove.hidden=list.length===1;
    }
    form.querySelector('.pe-summary').textContent=`共 ${list.length} 个规格，${count} 个在售`;
  }
  const fileInput=form.querySelector('input[type=file]');
  const coverButton=form.querySelector('[data-cover]');
  fileInput.addEventListener('change',async()=>{
    const file=fileInput.files[0];
    if(!file)return;
    const submit=form.querySelector('[type=submit]');
    const error=form.parentElement.querySelector('.catalog-error');
    submit.disabled=coverButton.disabled=true;
    try{
      image=await readImage(file);
      form.querySelector('.pe-cover img').src=image;
      error.hidden=true;
    }catch(err){
      error.textContent=err.message||'图片读取失败';
      error.hidden=false;
      error.scrollIntoView({block:'nearest'});
    }finally{
      submit.disabled=coverButton.disabled=false;
      fileInput.value='';
    }
  });
  form.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const row=button.closest('.pe-sku');
    if(button.matches('[data-cover]'))fileInput.click();
    if(button.matches('[data-add]')){
      const list=form.querySelector('.pe-rows');
      list.insertAdjacentHTML('beforeend',skuRow(rowTemplate()));
      list.lastElementChild.querySelector('input').focus();
    }
    if(button.matches('[data-remove]'))row.remove();
    if(button.matches('[data-follow]'))row.querySelector('[name=base]').value='';
    preview();
  });
  form.addEventListener('input',preview);
  preview();
  if(skuId){
    const row=rows().find(r=>r.dataset.sku===skuId);
    row?.querySelector('[name=base]').focus();
    row?.scrollIntoView({block:'center'});
  }
  return {read:()=>({version:state.version,product:{
    id:p?.id,name:fields.namedItem('name').value,categoryId:fields.category.value,productTypeId:fields.productTypeId.value,sort:Number(fields.sort.value),
    subtitle:fields.subtitle.value,brand:fields.brand.value,description:fields.description.value,image,skus:rows().map(rowValue)
  }})};
}
