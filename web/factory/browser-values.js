export const randomUUID=()=>globalThis.crypto.randomUUID();

// Factory comparisons operate on JSON data and on maps of numeric item counts.
// Key insertion order is irrelevant for objects and maps, but matters for arrays.
export function isDeepStrictEqual(a,b) {
  if(Object.is(a,b))return true;
  if(!a || !b || typeof a!=='object' || typeof b!=='object')return false;
  if(a instanceof Map || b instanceof Map){
    return a instanceof Map && b instanceof Map && a.size===b.size &&
      [...a].every(([key,v])=>b.has(key) && isDeepStrictEqual(v,b.get(key)));
  }
  if(Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k)&&isDeepStrictEqual(a[k],b[k]));
}
