import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeed } from '../seed.js';
import { publicState, migrateState, transact } from '../domain.js';

function demo(){
  let s=createSeed();
  function run(type,args){
    const tx=transact(s,{type,...args});
    s=tx.state;
    return tx.result;
  }
  return {run,get state(){return s},save:(kind,entry)=>run('dictionary.save',{kind,entry}).id};
}

test('旧版自营商品、类目定价、分组、历史订单可迁移，重复迁移不改数据',()=>{
  const old=createSeed();
  old.schemaVersion=3;
  delete old.dictionary;
  const p=old.products[0];
  p.productSource='platform';
  delete p.categoryId;
  delete p.productTypeId;
  old.groups[0].categories=['居家生活'];
  old.settings.categoryRules={居家生活:{mode:'fixed',value:5}};
  const s=migrateState(old);
  assert.equal(s.schemaVersion,7);
  assert.equal(s.products[0].productSource,'platform');
  assert.equal(s.products[0].categoryId,'home');
  assert.equal(s.products[0].price,1380);
  assert.deepEqual(s.groups[0].categories,['home']);
  assert.deepEqual(s.orders,old.orders);
  assert.equal(migrateState(s),s);
});

test('改名保留渠道映射、定价与分组，停用暂停新导入',()=>{
  const d=demo();
  d.run('pricing.publish',{categoryRules:{home:{mode:'fixed',value:2}}});
  d.save('category',{id:'home',name:'家居用品'});
  d.save('productType',{id:'physical',name:'实物'});
  const offer=publicState(d.state).channelOffers.find(x=>x.id==='flask-mini');
  assert.equal(offer.category,'家居用品');
  assert.equal(offer.productType,'实物');
  assert.equal(offer.skus[0].price,970);
  assert.equal(d.state.products[0].category,'家居用品');
  assert(d.state.groups[0].categories.includes(offer.categoryId));
  const args={skuIds:[offer.skus[0].id],publish:true};
  d.save('category',{id:'home',name:'家居用品',enabled:false});
  assert.throws(()=>d.run('product.importBatch',args),/映射/);
  assert(d.state.products[0].onSale);
  d.save('category',{id:'home',name:'家居用品',enabled:true});
  d.run('product.importBatch',args);
  assert.equal(d.state.products.at(-1).categoryId,'home');
});

test('新增自营类型仅限实物模板，阻止重复名称与移除使用中的项',()=>{
  const d=demo(),categoryId=d.save('category',{name:'书籍'});
  const productTypeId=d.save('productType',{name:'专业教材',subtype:'physical'});
  assert.throws(()=>d.save('category',{name:'书籍'}),/重复/);
  const product={categoryId,productTypeId,name:'培训教材',sort:30,
    skus:[{variant:'一册',basePrice:22,stock:2,minQty:1,onSale:true}]};
  assert.throws(()=>d.run('product.save',{product:{...product,productTypeId:'video'}}),/交付/);
  d.run('product.save',{product});
  assert.equal(d.state.products[0].productType,'专业教材');
  assert.throws(()=>d.save('productType',{id:productTypeId,name:'专业教材',subtype:'video'}),/交付/);
  assert.throws(()=>d.run('dictionary.delete',{kind:'category',id:categoryId}),/使用/);
  const id=d.save('category',{name:'临时分类'});
  d.run('dictionary.delete',{kind:'category',id});
  assert(!d.state.dictionary.category.some(c=>c.id===id));
});

test('分组图标支持覆盖和还原，拒绝外部链接',()=>{
  const d=demo(),save=iconImage=>d.run('group.save',{group:{...d.state.groups[0],iconImage}});
  const icon='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  save(icon);
  assert.equal(d.state.groups[0].iconImage,icon);
  assert.throws(()=>save('https://example.com/image.png'),/图标/);
  save('');
  assert.equal(d.state.groups[0].iconImage,'');
  assert.equal(d.state.groups[0].icon,'house');
});
