import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../seed.js';
import {publicState,transact} from '../domain.js';

const productId='flask';
function demo(){
  let state=createSeed();
  const product=()=>state.products.find(p=>p.id===productId);
  const run=(type,args={})=>{
    const tx=transact(state,{type,...args});
    state=tx.state;
    return tx.result;
  };
  const sk=product().skus[0];
  const item={productId,skuId:sk.id,variant:sk.variant,price:sk.price,quoteKey:sk.quoteKey,qty:1};
  return {get state(){return state},product,item,run,skuId:sk.id};
}

test('移除保留快照、原单与库存，停止上架和兑换',()=>{
  const d=demo(),{skuId}=d,before=d.product(),orders=d.state.orders;
  d.run('cart.set',d.item);
  d.run('product.remove',{productId});
  const snapshot=d.product().removalSnapshot;
  assert.deepEqual(snapshot.skus,before.skus);
  assert.ok(snapshot.orderCount>0);
  assert.deepEqual(d.state.orders,orders);
  assert.equal(d.product().onSale,false);
  assert.throws(()=>d.run('product.update',{productId,changes:{onSale:true}}),/移除/);
  assert.throws(()=>d.run('product.save',{product:before}),/移除/);
  assert.throws(()=>d.run('sku.update',{productId,skuId,changes:{onSale:true}}),/移除/);
  assert.throws(()=>d.run('cart.set',d.item),/下架/);
  assert.throws(()=>d.run('order.create',{items:[d.item],requestId:'old',addressId:'address-demo'}),/移除/);
  d.run('cart.set',{...d.item,qty:0});
  assert.equal(d.state.cart.length,0);
  d.run('channel.sync',{skuId,stock:25,basePrice:38,channelOnSale:true});
  d.run('pricing.publish',{ratio:24});
  assert.equal(d.product().onSale,false);
  assert.deepEqual(d.product().removalSnapshot,snapshot);
  const offer=publicState(d.state).channelOffers.find(p=>p.productId===productId);
  assert.equal(offer.importedCount,0);
  assert.equal(offer.skus[0].price,912);
  assert.equal(offer.skus[0].stock,25);
});

test('重新选品仅恢复选中规格，旧报价失效，重复移除不覆盖先前快照',()=>{
  const d=demo(),skuIds=[d.skuId];
  d.run('product.remove',{productId});
  const previous=d.product().removalSnapshot;
  assert.equal(d.run('product.importBatch',{skuIds,publish:true}).published,1);
  assert.equal(d.product().removedAt,undefined);
  assert.equal(d.product().onSale,true);
  assert.equal(d.product().variants.length,1);
  assert.throws(()=>d.run('order.create',{items:[d.item],requestId:'stale',addressId:'address-demo'}),/变动/);
  d.run('product.update',{productId,changes:{onSale:true}});
  assert.equal(d.product().skus.filter(sk=>sk.onSale).length,1);
  assert.equal(d.run('product.importBatch',{skuIds,publish:true}).existing,1);
  d.run('product.remove',{productId});
  assert.equal(d.product().removalSnapshot.skus.length,1);
  assert.deepEqual(d.product().removalHistory[0],previous);
});

test('自营只允许上下架，渠道停售的规格重新导入后待上架',()=>{
  const d=demo();
  const {id}=d.run('product.save',{product:{name:'自营杯',categoryId:'home',sort:1,
    skus:[{variant:'白',stock:1,minQty:1,basePrice:1,onSale:true}]}});
  assert.throws(()=>d.run('product.remove',{productId:id}),/自营/);
  d.run('product.update',{productId:id,changes:{onSale:false}});
  d.run('channel.sync',{skuId:d.skuId,channelOnSale:false});
  d.run('product.remove',{productId});
  assert.equal(d.run('product.importBatch',{skuIds:[d.skuId],publish:true}).draft,1);
  assert.equal(d.product().onSale,false);
});
