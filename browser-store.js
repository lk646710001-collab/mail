import { publicState, transact, migrateState } from './domain.js?v=4.0.0';
import { createSeed } from './seed.js?v=4.0.0';
import { nextChannelEvent } from './fulfillment.js?v=4.0.0';

import {edition} from './edition.js?v=4.0.0';
const databaseName = 'expert-mall-demo:' + new URL('.', import.meta.url).pathname + (edition==='v3'?'':edition);
const storeName = 'demo';
const stateKey = 'state';
const changeKey = databaseName + ':changed';
const listeners = new Set();
let connection, latest, channel, channelTimer, marketingTimer, nextBoundary, watching = false;

function database() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 8);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) {
        request.result.createObjectStore(storeName).add(createSeed(Date.now(),edition), stateKey);
        return;
      }
      const store = request.transaction.objectStore(storeName);
      const read = store.get(stateKey);
      read.onsuccess = () => {
        if (!read.result) { request.transaction.abort(); return; }
        try { store.put(migrateState(read.result), stateKey); }
        catch { request.transaction.abort(); }
      };
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      db.onclose = () => { connection = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(new Error('无法打开演示数据，请检查浏览器的网站存储权限。'));
  }).catch(error => { connection = undefined; throw error; });
  return connection;
}

async function access(action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    // IndexedDB serializes writes to this store across tabs. Check the business
    // rules inside that transaction so both tabs see the last committed balance.
    const tx = db.transaction(storeName, action ? 'readwrite' : 'readonly');
    const store = tx.objectStore(storeName);
    const request = store.get(stateKey);
    let outcome, failure;
    request.onsuccess = () => {
      try {
        const current = request.result;
        if (!current) throw new Error('浏览器中的演示存档无法读取，请重新打开工作台。');
        if(current.edition!==edition)throw new Error('演示存档版本不匹配，请重新打开工作台。');
        outcome = action ? transact(current, action) : { state: current };
        if (outcome.state !== current) store.put(outcome.state, stateKey);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    tx.onabort = () => reject(failure || new Error('浏览器未能完成本次数据读写，请检查可用空间及存储权限。'));
    tx.oncomplete = () => resolve(outcome);
  });
}

function deliver(state) {
  if (latest && (latest.version>state.version||latest.version===state.version&&Date.now()<nextBoundary)) return;
  latest = publicState(state);
  scheduleChannel();
  scheduleMarketing();
  for (const listener of listeners) listener(latest);
}

// Scheduled price and validity changes do not mutate the persisted state.
function scheduleMarketing(){
  clearTimeout(marketingTimer);
  const now=Date.now();
  const dates=[...latest.flashes.filter(f=>f.published&&!f.endedAt).flatMap(f=>[f.start,f.end]),
    ...latest.batches.filter(b=>b.published).flatMap(b=>[b.claimStart,b.claimEnd,b.useStart,b.useEnd])];
  nextBoundary=dates.reduce((min,date)=>{
    const instant=Date.parse(date);
    return instant>now?Math.min(min,instant):min;
  },Infinity);
  if(Number.isFinite(nextBoundary))marketingTimer=setTimeout(()=>{
    if(Date.now()<nextBoundary)return scheduleMarketing();
    refresh().catch(()=>{marketingTimer=setTimeout(()=>refresh().catch(()=>{}),2000);});
  },Math.min(2147483647,nextBoundary-now+20));
}

// Each tab can wake the demo feed. Recheck the due event inside the write transaction.
function scheduleChannel(){
  clearTimeout(channelTimer);
  const event=nextChannelEvent(latest);
  if(!event)return;
  channelTimer=setTimeout(async()=>{
    try{
      const result=await act('channel.poll');
      if(result.changed===false)scheduleChannel();
    }catch(error){
      console.warn('渠道同步暂未完成',error);
      channelTimer=setTimeout(scheduleChannel,10000);
    }
  },Math.min(event.delay+40,2147483647));
}

async function refresh() {
  const { state } = await access();
  deliver(state);
}

function watch() {
  if (watching) return;
  watching = true;
  const sync = () => refresh().catch(() => { /* Recheck on the next notification or focus. */ });
  try {
    channel = new BroadcastChannel(changeKey);
    channel.onmessage = sync;
  } catch { /* The storage event also reaches other tabs. */ }
  window.addEventListener('storage', event => { if (event.key === changeKey) sync(); });
  window.addEventListener('pageshow', sync);
  window.addEventListener('focus', sync);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync();
  });
}

export async function connect(listener) {
  watch();
  listeners.add(listener);
  if (latest) listener(latest);
  try {
    await refresh();
  } catch (error) {
    listeners.delete(listener);
    throw error;
  }
  return () => listeners.delete(listener);
}

export async function act(type, payload = {}) {
  const { state, result } = await access({ ...payload, type });
  // Only announce a change after the transaction has committed to disk.
  deliver(state);
  if(result.changed===false)return result;
  if (channel) channel.postMessage(state.version);
  else {
    try { localStorage.setItem(changeKey, String(state.version)); }
    catch { /* Foreground tabs refresh even when localStorage is unavailable. */ }
  }
  return result;
}
