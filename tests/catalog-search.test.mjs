import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../seed.js';
import {publicState,transact} from '../domain.js';
import {channelLookup,matchesCodes} from '../catalog-search.js';

test('完整第三方 SKU 精确优先，支持大小写、空格与片段，保留前导零',()=>{
  const p={productSource:'channel',skus:['MG-A-01','MG-A-010','MG-A-1'].map(channelSkuId=>({channelSkuId}))};
  const matches=f=>{
    const lookup=channelLookup([p],[],f);
    return p.skus.filter(s=>matchesCodes(p,s,f,lookup)).map(s=>s.channelSkuId);
  };
  assert.deepEqual(matches({channelSku:' mg-A-01 '}),['MG-A-01']);
  assert.deepEqual(matches({q:' mg-A-01 '}),['MG-A-01']);
  assert.deepEqual(matches({channelSku:'a-0'}),['MG-A-01','MG-A-010']);
  assert.deepEqual(matches({channelSku:'MG-A-1'}),['MG-A-1']);
  assert.equal(channelLookup([p],[],{channelSku:'MG-A-00'}).state,'missing');
  assert.equal(matchesCodes({productSource:'platform',name:'MG-A-01'},{id:'MG-A-01'},{channelSku:'mg-a-01'}),false);
});

test('SKU 在库结论与整款上下架、其他筛选独立，支持部分恢复及未选入规格',()=>{
  let s=createSeed();
  const find=channelSku=>channelLookup(s.products,publicState(s).channelOffers,{channelSku,origin:'platform'});
  const run=(type,args)=>{s=transact(s,{type,...args}).state;};
  const first='MG-FLASK-001',second='MG-FLASK-002';
  assert.equal(find(second).state,'stock');
  assert.equal(find(second).s.variant,'云雾白 · 500 mL');
  assert.equal(find('MG-FLASK-MINI-001').state,'unselected');
  run('sku.update',{productId:'flask',skuId:second,changes:{onSale:false}});
  assert.equal(find(second).state,'stock');
  assert.equal(find(second).s.onSale,false);
  run('product.remove',{productId:'flask'});
  assert.equal(find(first).state,'removed');
  assert.equal(find(second).state,'removed');
  run('product.importBatch',{skuIds:[first],publish:true});
  assert.equal(find(first).state,'stock');
  assert.equal(find(second).state,'removed');
  run('product.importBatch',{skuIds:[second],publish:false});
  assert.equal(find(second).state,'stock');
  assert.equal(find(second).s.onSale,false);
});
