// The client writes one assignment containing literals. Never load a Lua runtime.
export const maxSavedBytes = 8 * 1024 * 1024;
export function parseSavedVariables(input) {
  if (typeof input !== 'string' || Buffer.byteLength(input) > maxSavedBytes) throw new Error('SavedVariables file exceeds 8 MiB.');
  let at=0, nodes=0;
  const fail=() => { throw new Error('Unsupported or incomplete SavedVariables data at character '+at+'.'); };
  const names=/[A-Za-z_][A-Za-z_0-9]*/y;
  const numbers=/-?[0-9]+/y;
  function trivia() {
    while (at<input.length) {
      if (/\s/.test(input[at])) { at++; continue; }
      if (!input.startsWith('--',at)) break;
      if (input.startsWith('--[',at) && input[at+3]==='[') fail();
      const end=input.indexOf('\n',at+2);
      at=end<0?input.length:end+1;
    }
  }
  function token(re) {
    trivia();
    re.lastIndex=at;
    const match=re.exec(input);
    if (!match) fail();
    at=re.lastIndex;
    return match[0];
  }
  function accept(char) {
    trivia();
    if (input[at]!==char) return false;
    at++;
    return true;
  }
  function need(char) { if (!accept(char)) fail(); }
  function str() {
    const quote=input[at++];
    let value='';
    while (at<input.length) {
      const c=input[at++];
      if (c===quote) return value;
      if (c==='\n' || c==='\r') fail();
      if (c!=='\\') {value+=c;continue;}
      const e=input[at++];
      const escapes={'\\':'\\','"':'"',"'":"'","n":"\n","r":"\r","t":"\t"};
      if (Object.hasOwn(escapes,e)) {value+=escapes[e];continue;}
      if (!e || !/[0-9]/.test(e)) fail();
      let digits=e;
      while (digits.length<3 && at<input.length && /[0-9]/.test(input[at])) digits+=input[at++];
      if (Number(digits)>255) fail();
      value+=String.fromCharCode(Number(digits));
    }
    fail();
  }
  function integer() {
    const n=Number(token(numbers));
    if (!Number.isSafeInteger(n)) fail();
    return n;
  }
  function quoted() { return input[at]==='"' || input[at]==="'"; }
  function literal(depth) {
    if (++nodes>500000 || depth>32) fail();
    trivia();
    if (quoted()) return str();
    if (/[0-9-]/.test(input[at]||' ')) return integer();
    if (accept('{')) {
      const row=Object.create(null);
      let next=1;
      while (!accept('}')) {
        let key;
        if (accept('[')) {
          trivia(); key=quoted()?str():integer();
          need(']');need('=');
        } else {
          const start=at;
          if (/[a-z_]/i.test(input[at]||' ')) {
            const name=token(names);
            if (accept('=')) key=name; else at=start;
          }
          if (key===undefined) key=next++;
        }
        if (String(key).length>256 || ['__proto__','constructor','prototype'].includes(key) || Object.hasOwn(row,key)) fail();
        row[key]=literal(depth+1);
        if (!accept(',') && !accept(';')) {need('}');break;}
      }
      return row;
    }
    const name=token(names);
    if (name==='true' || name==='false') return name==='true';
    if (name==='nil') return null;
    fail();
  }
  if (token(names)!=='GoblinworksAccountData') fail();
  need('=');
  const doc=literal(0);
  accept(';');trivia();
  if (at!==input.length || !doc || typeof doc!=='object') fail();
  return doc;
}
