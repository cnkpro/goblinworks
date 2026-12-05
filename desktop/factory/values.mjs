export function problem(message, status = 400) {
  return Object.assign(new Error(message), {status});
}
export function requireValue(condition, message, status = 400) {
  if (!condition) throw problem(message,status);
}
const safeKey = key => !['__proto__','constructor','prototype'].includes(key);
export function object(value, label) {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(value)), label+' must be an object.');
  requireValue(Object.keys(value).every(safeKey),label+' contains an invalid key.');
  return value;
}
export function fields(value, allowed, label) {
  object(value,label);
  requireValue(Object.keys(value).every(k=>allowed.includes(k)),label+' contains an unsupported field.');
}
export function text(value, label, max=120) {
  requireValue(typeof value === 'string' && value.trim().length > 0 && value.length <= max &&
    !/[\x00-\x1f\x7f]/.test(value),label+' must contain valid text.');
  return value.trim();
}
export function whole(value, label, max=Number.MAX_SAFE_INTEGER) {
  requireValue(Number.isSafeInteger(value) && value>=0 && value<=max,label+' must be a nonnegative whole number.');
  return value;
}
export function list(value, label, max) {
  requireValue(Array.isArray(value) && value.length<=max,label+' must be a list within its size limit.');
  return value;
}
export function id(value, label='ID') {
  requireValue(typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(value) && safeKey(value),label+' is invalid.');
  return value;
}
export function dictionary(value, label, max, convert) {
  const entries=Object.entries(object(value,label));
  requireValue(entries.length<=max,label+' exceeds the maximum number of entries.');
  return Object.fromEntries(entries.map(([k,v])=>[k,convert(v,k)]));
}
export function oneOf(value, allowed, label) {
  requireValue(allowed.includes(value),'Invalid '+label+'.');
  return value;
}
export function instant(value, label) {
  requireValue(typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value)),label+' must be a UTC timestamp.');
  return new Date(value).toISOString();
}
export const optional = (value,convert) => value==null?null:convert(value);
export function unique(values,label) {
  requireValue(values.length===new Set(values.map(k=>k.toLowerCase())).size,label+' contains duplicate entries.');
  return values;
}
export function strings(value,label,max=128) {
  return unique(list(value,label,max).map(v=>text(v,label)),label);
}
export function recipeId(value) {
  requireValue(typeof value==='string' && /^[^:\x00-\x1f]{1,60}:[1-9]\d{0,9}$/.test(value),'Invalid catalog recipe ID.');
  return value;
}
