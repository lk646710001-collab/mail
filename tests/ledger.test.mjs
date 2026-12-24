import test from 'node:test';
import assert from 'node:assert/strict';
import {ledgerSummary,walletEntries} from '../ledger.js';

test('个人收支只展示本人成功扣豆和到账退豆，取消、期初、暂扣及释放均隐藏',()=>{
  const uid='123';
  const state={uid,orders:[{uid,id:'EX1',items:[{name:'保温杯',skuId:'sku1'}]}],
    aftersales:[{id:'AS1',items:[{skuId:'sku1'}]}],
    ledger:[
      {kind:'refund',orderId:'EX1',afterId:'AS1',amount:640},
      {kind:'release',orderId:'EX2',amount:800},
      {kind:'hold',orderId:'EX2',amount:-800},
      {kind:'debit',orderId:'EX1',amount:-1280,delta:0,title:'暂扣转实扣'},
      {kind:'hold',orderId:'EX1',amount:-1280},
      {kind:'debit',orderId:'EX3',amount:-480,uid:'456'},
      {kind:'opening',amount:10000}
    ].map(l=>({uid,...l}))};
  assert.deepEqual(walletEntries(state).map(l=>[l.title,l.amount]),
    [['退豆到账 · 保温杯',640],['兑换成功 · 保温杯',-1280]]);
  assert.equal(state.ledger.length,7);
  assert.deepEqual(walletEntries({...state,uid:'other'}),[]);
});

test('平台收支按实扣和退豆统计，暂扣转实扣不漏算，释放、暂扣和期初不计入',()=>{
  const ledger=[
    {kind:'opening',amount:5000,delta:5000},
    {kind:'hold',amount:-300,delta:-300},
    {kind:'release',amount:300,delta:300},
    {kind:'hold',amount:-800,delta:-800},
    {kind:'debit',amount:-800,delta:0},
    {kind:'debit',amount:-1000,delta:-1000},
    {kind:'refund',amount:500,delta:500}
  ];
  assert.deepEqual(ledgerSummary(ledger),{income:1800,expense:500,net:1300,debits:2,refunds:1});
  assert.deepEqual(ledgerSummary(ledger.filter(l=>l.kind==='refund')),
    {income:0,expense:500,net:-500,debits:0,refunds:1});
  assert.deepEqual(ledgerSummary([]),{income:0,expense:0,net:0,debits:0,refunds:0});
});
