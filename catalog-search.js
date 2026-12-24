const normalize = value => String(value ?? '').trim().toLowerCase();

// Look up the individual mapping, including SKUs left out of a partial re-import.
export function channelLookup(products, offers, filters) {
  const explicit = normalize(filters.channelSku);
  const key = explicit || normalize(filters.q);
  if (!key) return null;
  let partial = false;
  for (const list of [products, offers]) {
    for (const p of list) {
      if (p.productSource !== 'channel') continue;
      for (const s of p.skus) {
        const code = normalize(s.channelSkuId);
        if (code === key) {
          const state = list === offers ? 'unselected' : p.removedAt || s.removedAt ? 'removed' : 'stock';
          return {key, state, p, s};
        }
        if (code.includes(key)) partial = true;
      }
    }
  }
  return explicit ? {key, state:partial?'partial':'missing'} : null;
}

export function matchesCodes(p,s,filters,lookup) {
  const channel = p.productSource==='channel' ? normalize(s.channelSkuId) : '';
  if (lookup?.s && channel!==lookup.key) return false;
  if (filters.channelSku && !channel.includes(normalize(filters.channelSku))) return false;
  const key = normalize(filters.q);
  return !key || [p.name,p.id,p.productId,p.offerId,p.platformSpuId,p.channelSpuId,
    s.skuId,s.id,s.platformSkuId,channel,s.variant].some(value=>normalize(value).includes(key));
}
