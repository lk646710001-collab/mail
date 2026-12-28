export const editionNames={v1:'自营商城',v2:'多渠道接入',v3:'营销与渠道运营'};
const requested=new URLSearchParams(globalThis.location?.search).get('edition');
export const edition=Object.hasOwn(editionNames,requested)?requested:'v1';
export const hasChannels=edition!=='v1';
export const hasMarketing=edition==='v3';

// Separate storefront and order-only entrypoints for the original welfare mall.
export const legacyMallUrl='';
export const legacyOrdersUrl='';

export function withEdition(href,version=edition){
  const current=globalThis.location?.href||'https://example.org/mail/';
  const url=new URL(href,current);
  if(url.origin!==new URL(current).origin)return url.href;
  url.searchParams.set('edition',Object.hasOwn(editionNames,version)?version:edition);
  return url.pathname+url.search+url.hash;
}
