import fs from 'node:fs';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ROOT,check} from '../../shared/io.mjs';
import {localReference} from '../../shared/references.mjs';
const exe=promisify(execFile);
const system=path.join(process.env.SystemRoot||'C:\\Windows','System32');
export function projectFile(workspace,relative) {
  check(workspace && relative && typeof relative==='string' && !path.isAbsolute(relative)&&!relative.includes(':')&&!relative.split(/[\\/]/).includes('..'),'无效的项目路径');
  const root=fs.realpathSync(workspace),abs=fs.realpathSync(path.join(root,relative));
  const rel=path.relative(root,abs);
  check(!rel.startsWith('..')&&!path.isAbsolute(rel)&&!rel.split(path.sep).includes('.git')&&fs.statSync(abs).isFile(),'文件位于项目之外');
  return abs;
}
export function previewReference(workspace,raw) {
  const item=check(localReference(raw),'仅支持本项目内的文件链接');
  const relative=path.isAbsolute(item.path)?path.relative(workspace,item.path):item.path;
  check(!relative.startsWith('..')&&!path.isAbsolute(relative),'链接指向项目之外，未读取');
  const file=projectFile(workspace,relative);
  const result={relative,name:path.basename(file),line:item.line};
  const extension=path.extname(file).toLowerCase();
  const canOpen=/^\.(?:md|txt|log|csv|pdf|png|jpe?g|gif|webp|xlsx?|docx?|pptx?)$/.test(extension);
  if(/\.(?:exe|com|msi|lnk|url|scr|hta|reg|pif|cpl|dll|sys|bat|cmd|zip|asar)$/i.test(file))throw new Error('此类文件不可作为预览打开');
  const text=!/^\.(?:pdf|png|jpe?g|gif|webp|xlsx?|docx?|pptx?)$/.test(extension);
  if(!text||fs.statSync(file).size>1024*1024)return {...result,canOpen};
  const data=fs.readFileSync(file);
  if(data.includes(0))return {...result,canOpen};
  const lines=new TextDecoder('utf-8',{fatal:true}).decode(data).split(/\r?\n/);
  const first=Math.max(0,Math.min(item.line-1,lines.length-1)-14),last=Math.min(first+90,lines.length);
  return {...result,canOpen,first:first+1,count:lines.length,text:lines.slice(first,last).map(v=>v.length>2400?v.slice(0,2400)+'…':v).join('\n')};
}
export function attachedFile(workspace,relative) {
  const file=projectFile(workspace,relative),name=path.basename(file);
  const type=({'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif','.pdf':'application/pdf'})[path.extname(file).toLowerCase()];
  check(fs.statSync(file).size<=(type?8:1)*1024*1024,'附件过大，文本上限 1 MB，图片与 PDF 上限 8 MB');
  const data=fs.readFileSync(file);
  if(type) return {kind:type==='application/pdf'?'pdf':'image',mime:type,name,data:data.toString('base64')};
  check(!data.includes(0),'不支持这种二进制文件');
  return {kind:'text',name,text:new TextDecoder('utf-8',{fatal:true}).decode(data)};
}
export async function pickFolder() {
  const cmd='Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $dlg=New-Object System.Windows.Forms.FolderBrowserDialog; $dlg.ShowNewFolderButton=$true; if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dlg.SelectedPath) }';
  const result=await exe(path.join(system,'WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-STA','-NonInteractive','-Command',cmd],{windowsHide:true,encoding:'utf8',timeout:120000});
  return {path:result.stdout.replace(/^\uFEFF/,'').trim()};
}
function launch(file,args) {
  return new Promise((resolve,reject)=>{
    const p=spawn(file,args,{windowsHide:true,detached:true,stdio:'ignore',shell:false});
    p.once('error',reject);p.once('spawn',()=>{p.unref();resolve({ok:true});});
  });
}
export function openProject(workspace,relative,reveal) {
  const file=projectFile(workspace,relative);
  if(!reveal) check(/\.(txt|md|log|csv|png|jpe?g|webp|gif|pdf|docx|xlsx|pptx)$/i.test(file),'此类文件支持在文件夹中定位');
  return launch(path.join(process.env.SystemRoot,'explorer.exe'),reveal?['/select,',file]:[file]);
}
export function showFolder(key,store) {
  const dir=({data:store.dataDir,logs:path.join(ROOT,'logs'),root:ROOT,cache:path.join(ROOT,'cache'),backups:path.join(ROOT,'backups')})[key];
  check(typeof dir==='string'&&fs.statSync(dir).isDirectory(),'目录不可用');
  return launch(path.join(process.env.SystemRoot,'explorer.exe'),[dir]);
}
export function showApp(id='',settings='') {
  return launch(path.join(ROOT,'AgentCollab.exe'),[...(id?['--session='+id]:[]),...(settings?['--settings=connections']:[])]);
}
export async function storage(store) {
  const size=async root=>{
    let total=0;
    const stack=[root];
    while(stack.length) {
      const dir=stack.pop();
      try {
        const entries=await fs.promises.readdir(dir,{withFileTypes:true});
        for(const file of entries) {
          const f=path.join(dir,file.name);
          if(file.isDirectory()) stack.push(f);
          else if(file.isFile()) total+=(await fs.promises.stat(f).catch(()=>({size:0}))).size;
        }
      } catch {}
    }
    return total;
  };
  return Promise.all(['data','cache','logs','backups'].map(async k=>{
    const folder=k==='data'?store.dataDir:path.join(ROOT,k);
    return {key:k,folder,bytes:await size(folder)};
  }));
}
