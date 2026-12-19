// Input counts include cached reads where they are already part of the engine total.
const integer=n=>Number.isSafeInteger(n)&&n>=0;
export function usageOf(raw,source=''){
 if(!raw)return;
 const input=raw.inputTokens??raw.input_tokens??raw.prompt_tokens??raw.input;
 const output=raw.outputTokens??raw.output_tokens??raw.completion_tokens??raw.output;
 const cache=raw.cachedInputTokens??raw.cached_input_tokens??raw.prompt_tokens_details?.cached_tokens??raw.cachedReadTokens??raw.cacheReadTokens??raw.cacheRead;
 const pi=source==='pi'?(integer(raw.cacheRead)?raw.cacheRead:0)+(integer(raw.cacheWrite)?raw.cacheWrite:0):0;
 const total=raw.totalTokens??raw.total_tokens??(integer(input)&&integer(output)?input+output+pi:undefined);
 if(!integer(total))return;
 return {totalTokens:total,...(integer(input)?{inputTokens:input+pi}:{}),...(integer(output)?{outputTokens:output}:{}),
  ...(integer(cache)?{cachedInputTokens:cache}:{}),...(integer(raw.thoughtTokens)?{thoughtTokens:raw.thoughtTokens}:{}),
  ...(raw.partial?{partial:true}:{})};
}
export function accumulate(a,b){
 if(!a)return b;
 if(!b)return {...a,partial:true};
 const usage={totalTokens:a.totalTokens+b.totalTokens};
 for(const k of ['inputTokens','outputTokens','cachedInputTokens','thoughtTokens'])if(integer(a[k])&&integer(b[k]))usage[k]=a[k]+b[k];
 if(a.partial||b.partial)usage.partial=true;
 return usage;
}
export function codexTurn(){
 let base,last;
 return {
   add(raw){
    const part=usageOf(raw?.last),total=usageOf(raw?.total);
    if(!total){if(part&&!base)last={...part,partial:true};return;}
    if(!base){
      if(!part||part.totalTokens>total.totalTokens){if(part)last={...part,partial:true};return;}
      base={};
      for(const k in total)if(integer(total[k])&&integer(part[k]))base[k]=total[k]-part[k];
    }
    const next={};
    for(const k in base)if(integer(total[k])&&total[k]>=base[k])next[k]=total[k]-base[k];
    if(!integer(next.totalTokens)||last&&next.totalTokens<last.totalTokens){
      if(last)last={...last,partial:true};return;
    }
    last=next;
   },value:()=>last
 };
}
