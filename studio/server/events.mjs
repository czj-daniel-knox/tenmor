import {randomBytes} from 'node:crypto';
export class Events {
  constructor() {
    this.clients=new Set();
    this.session=randomBytes(8).toString('hex');
    this.n=0;this.queue=[];this.bytes=0;
    this.heartbeat=setInterval(()=>{for(const stream of this.clients) stream.write(': alive\n\n');},16000);
    this.heartbeat.unref();
  }
  get cursor(){return this.session+'.'+this.n;}
  publish=(type,id,data={})=>{
    this.n++;
    const e={type,id,data:structuredClone(data),cursor:this.cursor};
    const raw=JSON.stringify(e);
    this.queue.push({e,length:raw.length});
    this.bytes+=raw.length;
    while(this.queue.length>512 || (this.bytes>4000000 && this.queue.length>1)) this.bytes-=this.queue.shift().length;
    for(const res of this.clients) {
      if(res.writableLength>8000000) res.end();
      else res.write('id: '+e.cursor+'\ndata: '+raw+'\n\n');
    }
  };
  since(after) {
    const [boot,seq]=String(after||'').split('.');
    const offset=Number(seq)-(this.n-this.queue.length);
    if(boot!==this.session||!Number.isSafeInteger(offset)||offset<0||offset>this.queue.length)
      return {reset:true,events:[],cursor:this.cursor};
    const events=this.queue.slice(offset).map(v=>v.e);
    return {cursor:this.cursor,events};
  }
  stream(res,after) {
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store',Connection:'keep-alive'});
    res.write(': connected\n\n');
    const delta=this.since(after);
    if(delta.reset) res.write('data: '+JSON.stringify({type:'reset',cursor:this.cursor})+'\n\n');
    else for(const e of delta.events) res.write('id: '+e.cursor+'\ndata: '+JSON.stringify(e)+'\n\n');
    this.clients.add(res);
    res.on('close',()=>this.clients.delete(res));
  }
  close(){clearInterval(this.heartbeat);for(const res of this.clients)res.end();}
}
