import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed,channelOfferPool} from '../seed.js';
import {transact,migrateState} from '../domain.js';
import {productCodes} from '../catalog.js';

test('平台及迈戈编码独立，编辑、同步、成交及移除重选均保留映射',()=>{
  let state=createSeed();
  const run=(type,payload)=>{
    const tx=transact(state,{type,...payload});
    state=tx.state;
    return tx.result;
  };
  const productId='flask-mini',skuId='MG-FLASK-MINI-001';
  const current=()=>state.products.find(p=>p.id===productId);
  const values=p=>productCodes(p,p.skus[0]);
  run('product.importBatch',{skuIds:[skuId],publish:true});
  const codes=values(current());
  assert.match(codes.platformSpuId,/^SP-/);
  assert.match(codes.platformSkuId,/^SK-/);
  assert.equal(codes.channelSpuId,'MG-FLASK-MINI');
  assert.equal(codes.channelSkuId,skuId);
  run('product.save',{product:{...current(),channelSpuId:'INVALID',name:'新名称',
    skus:[{...current().skus[0],channelSkuId:'INVALID',platformSkuId:'INVALID'}]}});
  run('channel.sync',{skuId,stock:16});
  assert.deepEqual(values(current()),codes);
  const sku=current().skus[0];
  run('order.create',{requestId:'sample-codes',addressId:'address-demo',
    items:[{productId,skuId,qty:1,price:sku.price,quoteKey:sku.quoteKey}]});
  run('product.remove',{productId});
  assert.deepEqual(values(current().removalSnapshot),codes);
  run('product.importBatch',{skuIds:[skuId],publish:true});
  assert.deepEqual(values(current()),codes);
  for(const [key,value] of Object.entries(codes))assert.equal(state.orders[0].items[0][key],value);
});

test('旧存档升级保留原始键，历史快照补齐编码，未匹配规格不会伪造映射',()=>{
  const state=transact(createSeed(),{type:'product.remove',productId:'flask'}).state;
  state.schemaVersion=5;
  delete state.nextCatalogNumber;
  for(const p of state.products){
    for(const record of [p,p.removalSnapshot].filter(Boolean)){
      delete record.platformSpuId;
      delete record.channelSpuId;
      for(const sk of record.skus){
        delete sk.platformSkuId;
        delete sk.channelSkuId;
      }
    }
  }
  const unmatched=state.products.find(p=>p.id==='lamp').skus[0];
  unmatched.id=unmatched.skuId='unknown';
  const next=migrateState(state);
  assert.equal(next.schemaVersion,6);
  assert.equal(migrateState(next),next);
  assert.equal(next.products.find(p=>p.id==='lamp').skus[0].eligible,false);
  const spuIds=new Set(),skuIds=new Set();
  for(const p of next.products){
    assert.ok(p.platformSpuId&&!spuIds.has(p.platformSpuId));
    spuIds.add(p.platformSpuId);
    const source=channelOfferPool.find(o=>o.productId===p.id);
    assert.equal(p.channelSpuId,source?.offerId??null);
    for(const sk of p.skus){
      assert.ok(sk.platformSkuId&&!skuIds.has(sk.platformSkuId));
      skuIds.add(sk.platformSkuId);
      assert.equal(sk.channelSkuId,source?.skus.find(x=>x.id===sk.id)?.id??null);
    }
    if(p.removalSnapshot){
      assert.equal(p.removalSnapshot.platformSpuId,p.platformSpuId);
      assert.deepEqual(p.removalSnapshot.skus.map(sk=>sk.platformSkuId),p.skus.map(sk=>sk.platformSkuId));
    }
  }
  assert.deepEqual(next.products.map(p=>p.skus.map(sk=>sk.id)),state.products.map(p=>p.skus.map(sk=>sk.id)));
});
