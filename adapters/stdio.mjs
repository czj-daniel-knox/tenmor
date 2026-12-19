import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {check} from '../shared/io.mjs';

export function safeText(value,limit=20000) {
  return String(value??'').replace(/\b(Bearer|Basic)\s+\S+/ig,'$1 [已隐藏]')
    .replace(/((?:api[-_]?key|authorization|password|csrf[-_]?token|access[-_]?token)["']?\s*[:=]\s*["']?)[^\s"';,]+/ig,'$1[已隐藏]')
    .replace(/\bsk-[\w-]{10,}/g,'[已隐藏]').slice(0,limit);
}
export function deferred() {
  const d=Promise.withResolvers();
  d.promise.catch(()=>{});
  return d;
}
export class Wire {
  constructor({file,args,env},cwd,pi=false) {
    this.seq=0;this.pending=new Map();this.pi=pi;this.stderr='';
    this.child=spawn(file,args,{cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false,env:env||process.env});
    const stop=error=>{
      if(this.closed) return;
      this.closed=error||new Error('Agent 进程已退出');
      for(const {reject} of this.pending.values()) reject(this.closed);
      this.pending.clear();
      this.exit?.(this.closed);
    };
    this.child.stdin.on('error',stop);
    this.child.on('error',stop);
    this.child.stderr.setEncoding('utf8').on('data',s=>this.stderr=safeText((this.stderr+s).slice(-600)));
    this.child.once('close',code=>stop(new Error('Agent 已断开，退出码 '+code+(this.stderr?' · '+this.stderr:''))));
    createInterface({input:this.child.stdout,crlfDelay:Infinity}).on('line',line=>{
      let item;
      try {item=JSON.parse(line);} catch {return;}
      if(!item || typeof item!=='object')return;
      if(!this.pi && item.method && item.id!=null) {
        Promise.resolve().then(()=>this.request?.(item.method,item.params||{})).then(result=>{
          if(!this.closed) this.send(result==null?{id:item.id,error:{code:-32601,message:'Unsupported request'}}:{id:item.id,result});
        }).catch(()=>{ if(!this.closed) this.send({id:item.id,error:{code:-32603,message:'Request cancelled'}}); });
        return;
      }
      const waiter=this.pending.get(item.id);
      if(waiter && (this.pi?item.type==='response':!item.method)) {
        const error=item.error?.message||item.error || (item.success===false && '操作失败');
        if(error) waiter.reject(Object.assign(new Error(safeText(error,1500)),{code:item.error?.code}));
        else waiter.resolve((this.pi?item.data:item.result)??{});
        return;
      }
      try {this.notify?.(this.pi?item.type:item.method,this.pi?item:item.params||{});}catch(e){stop(e);}
    });
  }
  send(msg) {
    if(this.closed) throw this.closed;
    check(this.child.stdin.writable,'Agent 输入通道不可用');
    this.child.stdin.write(JSON.stringify(this.pi?msg:{jsonrpc:'2.0',...msg})+'\n');
  }
  call(method,params={},timeout=20000) {
    if(this.closed) return Promise.reject(this.closed);
    const id=this.pi?'r'+(++this.seq):++this.seq;
    return new Promise((resolve,reject)=>{
      const settle=fn=>v=>{clearTimeout(timer);this.pending.delete(id);fn(v);};
      const timer=timeout?setTimeout(()=>settle(reject)(new Error(method+' 等待超时')),timeout):undefined;
      this.pending.set(id,{resolve:settle(resolve),reject:settle(reject)});
      try {this.send(this.pi?{type:method,id,...params}:{method,id,params});} catch(e){settle(reject)(e);}
    });
  }
  close() {
    if(this.ending) return;
    this.ending=true;
    this.child.stdin.end();
    const timer=setTimeout(()=>{ if(this.child.exitCode==null) this.child.kill(); },2500);
    timer.unref();
    this.child.once('close',()=>clearTimeout(timer));
  }
}
