// Only recognize file-like text. The host revalidates it after resolving against the actual project.
export function localReference(value){
 if(typeof value!=='string'||value.length>2048)return;
 let path;
 try{path=decodeURIComponent(value.trim()).replaceAll('\\','/');}catch{return;}
 if(/^file:/i.test(path)){
   if(!/^file:\/\/\/[a-z]:\//i.test(path))return;
   path=path.slice(8);
 }
 path=path.replace(/^\/(?=[a-z]:\/)/i,'').replace(/^\.\//,'');
 const suffix=/(?:#L(\d+)(?:C\d+|-L?\d+)?|:(\d+)(?::\d+)?)$/i.exec(path);
 if(suffix)path=path.slice(0,-suffix[0].length);
 if(!path||/[?#<>"|*\x00-\x1f]/.test(path)||path.startsWith('/')||path.includes('//')||
    path.replace(/^[a-z]:\//i,'').includes(':')||path.split('/').some(v=>v==='..'||v==='.'||/^\.git$/i.test(v)||/[. ]$/.test(v)))return;
 if(!/(?:\.[a-z\d]{1,14}|(?:^|\/)(?:Dockerfile|Makefile|README|LICENSE))$/i.test(path))return;
 return {path,line:Math.max(1,Math.min(10000000,Number(suffix?.[1]||suffix?.[2]||1)))};
}
export function webReference(value){
 if(!/^https?:\/\//i.test(value)||value.length>8192)return;
 try{
   const url=new URL(value);
   if(url.host&&!url.username&&!url.password)return url.href;
 }catch{}
}
