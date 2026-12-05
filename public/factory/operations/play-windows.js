// Convert wall-time intervals into UTC intervals within each observed offset segment.
// A repeated local hour can produce two separate windows. A missing hour contributes none.
const DAY=86400000,MINUTE=60000;
const dayKey=stamp=>new Date(stamp).toISOString().slice(0,10);
function merge(rows){
  const merged=[];
  for(const [a,b] of rows.sort((u,v)=>u[0]-v[0])){
    const last=merged.at(-1);
    if(last&&a<last[1])last[1]=Math.max(last[1],b);
    else merged.push([a,b]);
  }
  return merged;
}
export function playWindows(settings={},now=Date.now(),horizonDays=14) {
  const end=now+horizonDays*DAY,limit=settings.maxSessionMinutes>0?settings.maxSessionMinutes*MINUTE:Infinity;
  if(!settings.windows?.length&&!settings.unavailableDates?.length&&limit===Infinity)return [[now,end]];
  const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:settings.timeZone||'UTC',year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function local(t){
    const p=Object.fromEntries(fmt.formatToParts(t).map(part=>[part.type,part.value]));
    return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);
  }
  const clock=t=>{const [h,m]=t.split(':').map(Number);return h*60+m;};
  const daysOff=new Set(settings.unavailableDates||[]);
  const windows=settings.windows?.length?settings.windows:[{days:[0,1,2,3,4,5,6],start:'00:00',end:'24:00'}];
  const localNow=local(now),day0=Math.floor(localNow/DAY)*DAY;
  const wall=[];
  for(let day=day0-DAY;day<end+2*DAY;day+=DAY){
    if(daysOff.has(dayKey(day)))continue;
    for(const w of windows){
      if(!w.days.includes(new Date(day).getUTCDay()))continue;
      const startMinute=clock(w.start),endMinute=clock(w.end);
      const a=day+startMinute*MINUTE;
      const b=day+(endMinute<=startMinute?(daysOff.has(dayKey(day+DAY))?1440:1440+endMinute):endMinute)*MINUTE;
      if(a<b)wall.push([a,b]);
    }
  }
  const periods=[];
  let left=day0-2*DAY,offset=local(left)-left;
  // Scan UTC offsets, then bisect changed spans to the actual transition minute.
  for(let right=left+12*3600000;right<end+4*DAY;right+=12*3600000){
    const next=local(right)-right;
    if(next===offset)continue;
    let lo=left,hi=right;
    while(hi-lo>MINUTE){
      const mid=Math.floor((lo+hi)/(2*MINUTE))*MINUTE;
      if(local(mid)-mid===offset)lo=mid;else hi=mid;
    }
    periods.push([left,hi,offset]);left=hi;offset=next;
  }
  periods.push([left,end+4*DAY,offset]);
  const utc=[];
  for(const [a,b] of merge(wall)){
    const parts=[];
    for(const [start,finish,offset] of periods){
      const x=Math.max(start,a-offset),y=Math.min(finish,b-offset);
      if(x<y){if(parts.at(-1)?.[1]===x)parts.at(-1)[1]=y;else parts.push([x,y]);}
    }
    let remaining=limit;
    for(const [x,y] of parts){
      // With no explicit play window, the first available session can start now.
      const start=settings.windows?.length?x:Math.max(now,x);
      if(start>=y)continue;
      const capped=Math.min(y,start+remaining);remaining-=capped-start;
      if(capped>now&&start<end&&capped>start)utc.push([Math.max(now,start),Math.min(end,capped)]);
    }
  }
  return merge(utc);
}
