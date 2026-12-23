import fs from 'node:fs';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ROOT,check} from '../../shared/io.mjs';
import {localReference} from '../../shared/references.mjs';
import {parseDocxPreview,parseXlsxPreview} from './office-preview.mjs';
const exe=promisify(execFile);
const system=path.join(process.env.SystemRoot||'C:\\Windows','System32');
const BLOCKED_PREVIEW_EXT=/\.(?:exe|com|msi|lnk|url|scr|hta|reg|pif|cpl|dll|sys|bat|cmd|zip|asar)$/i;
const IMAGE_MIMES={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.svg':'image/svg+xml'};
const LANG_MAP={'.js':'javascript','.mjs':'javascript','.cjs':'javascript','.ts':'typescript','.tsx':'typescript','.jsx':'javascript','.py':'python','.json':'json','.md':'markdown','.css':'css','.html':'html','.xml':'xml','.sql':'sql','.cs':'csharp','.ps1':'powershell','.sh':'bash','.yml':'yaml','.yaml':'yaml','.toml':'toml','.diff':'diff'};

export function projectPath(root,relative,{createParents=false}={}) {
  check(root && relative && typeof relative==='string' && !path.isAbsolute(relative)&&!relative.includes(':')&&!relative.includes('\0'),'无效的项目路径');
  const parts=relative.split(/[\\/]/).filter(v=>v&&v!=='.');
  check(parts.length && !parts.some(p=>p==='..'||p.toLowerCase()==='.git'||(process.platform==='win32'&&/[. ]$/.test(p))),'无效的项目路径');
  const base=fs.realpathSync.native(root);
  let abs=base;
  // 在创建下一级目录前先校验已存在的父目录，避免跟随 Junction 写出项目。
  for(const [i,part] of parts.entries()) {
    const next=path.join(abs,part);
    if(createParents&&!fs.lstatSync(next,{throwIfNoEntry:false})) {
      if(i===parts.length-1)return next;
      fs.mkdirSync(next);
    }
    abs=fs.realpathSync.native(next);
    const rel=path.relative(base,abs);
    check(rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel)&&!rel.split(path.sep).some(p=>p.toLowerCase()==='.git'),'文件位于项目之外',403);
  }
  return abs;
}

function resolveInside(root,relative) {
  const abs=projectPath(root,relative);
  check(fs.statSync(abs).isFile(),'目标不是文件');
  return abs;
}

export function projectFile(workspace,relative) {
  return resolveInside(workspace,relative);
}

const SEARCH_SKIP_DIRS=new Set(['.git','node_modules','dist','build','bin','obj','cache','.next','.venv','__pycache__','temp','logs','data']);

function searchRelativeMatches(roots, rawRel, { maxDepth = 6, maxEntries = 4000, maxMatches = 12 } = {}) {
  const target = String(rawRel || '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  if (!target || path.isAbsolute(target) || target.split('/').includes('..')) return [];
  const suffix = '/' + target;
  const matches = [];
  const seen = new Set();
  let scanned = 0;

  for (const ws of roots) {
    if (!ws || !fs.existsSync(ws)) continue;
    let realBase;
    try { realBase = fs.realpathSync.native(ws); } catch { continue; }
    const baseLower = realBase.toLowerCase();

    const walk = (dir, relDir, depth) => {
      if (depth > maxDepth || scanned >= maxEntries || matches.length >= maxMatches) return;
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const ent of entries) {
        if (scanned >= maxEntries || matches.length >= maxMatches) break;
        scanned += 1;
        if (ent.name.startsWith('.') && ent.name.toLowerCase() === '.git') continue;
        const childRel = relDir ? `${relDir}/${ent.name}` : ent.name;
        const childAbs = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (SEARCH_SKIP_DIRS.has(ent.name.toLowerCase())) continue;
          // 跳过指向项目外的符号链接目录
          if (ent.isSymbolicLink()) continue;
          walk(childAbs, childRel, depth + 1);
        } else if (ent.isFile()) {
          const norm = childRel.toLowerCase();
          if (norm === target || norm.endsWith(suffix)) {
            try {
              const realFile = fs.realpathSync.native(childAbs);
              const relCheck = path.relative(realBase, realFile);
              if (relCheck === '..' || relCheck.startsWith('..' + path.sep) || path.isAbsolute(relCheck)) continue;
              const dedupKey = realFile.toLowerCase();
              if (seen.has(dedupKey)) continue;
              seen.add(dedupKey);
              const stat = fs.statSync(realFile);
              matches.push({ root: ws, relative: childRel, file: realFile, name: ent.name, bytes: stat.size });
            } catch {}
          }
        }
      }
    };
    walk(realBase, '', 0);
  }
  return matches;
}

export function previewReference(workspaceOrList,raw,{allowExternal=false,extraAllowedDirs=[],full=false,media=null,localTools=null}={}) {
  const item=check(localReference(raw),'仅支持本项目内的文件链接');
  const roots=Array.isArray(workspaceOrList)?workspaceOrList.filter(Boolean):[workspaceOrList].filter(Boolean);
  const extras=Array.isArray(extraAllowedDirs)?extraAllowedDirs.filter(Boolean):[];
  let matchedRoot='',relative='',scope='project',file='';
  for(const ws of roots) {
    const rel=path.isAbsolute(item.path)?path.relative(ws,item.path):item.path;
    if(!rel.startsWith('..')&&!path.isAbsolute(rel)) {
      try { file=resolveInside(ws,rel); matchedRoot=ws; relative=rel; scope='project'; break; } catch {}
    }
  }
  // 当链接为相对路径或裸文件名（如 journal.mjs）且项目根目录直查未命中时，在当前项目子目录内安全反查
  if(!file && !path.isAbsolute(item.path)) {
    const found=searchRelativeMatches(roots,item.path);
    if(found.length===1) {
      file=resolveInside(found[0].root,found[0].relative);
      matchedRoot=found[0].root;
      relative=found[0].relative;
      scope='project';
    } else if(found.length>1) {
      throw Object.assign(new Error(`在项目中找到 ${found.length} 个同名文件，请选择要查看的文件`),{
        status:409,code:'ambiguous_file',
        meta:{query:item.path,line:item.line,candidates:found.map(m=>({relative:m.relative,root:m.root,name:m.name,bytes:m.bytes}))}
      });
    }
  }
  if(!file) {
    for(const dir of extras) {
      if(!fs.existsSync(dir)) continue;
      const rel=path.isAbsolute(item.path)?path.relative(dir,item.path):item.path;
      if(!rel.startsWith('..')&&!path.isAbsolute(rel)) {
        try { file=resolveInside(dir,rel); matchedRoot=dir; relative=rel; scope='attachment'; break; } catch {}
      }
    }
  }
  if(!file && path.isAbsolute(item.path)) {
    const candidate=path.resolve(item.path);
    const exists=fs.statSync(candidate,{throwIfNoEntry:false})?.isFile();
    if(exists) {
      const real=fs.realpathSync(candidate);
      const blocked=BLOCKED_PREVIEW_EXT.test(real)||real.split(path.sep).includes('.git');
      if(!allowExternal) {
        throw Object.assign(new Error('链接指向项目之外，未读取'),{
          status:403,code:'external_file',
          meta:{path:real,name:path.basename(real),line:item.line,exists:true,blocked}
        });
      }
      check(!blocked,'此类文件不可作为预览打开');
      file=real;matchedRoot=path.dirname(real);relative=real;scope='external';
    }
  }
  check(file, path.isAbsolute(item.path) ? '链接指向项目之外，未读取' : `在当前项目中未找到文件：${item.path}`, path.isAbsolute(item.path) ? 403 : 404);
  if(BLOCKED_PREVIEW_EXT.test(file))throw new Error('此类文件不可作为预览打开');
  const extension=path.extname(file).toLowerCase();
  const stat=fs.statSync(file);
  const canOpen=/^\.(?:m?[jt]sx?|cjs|py|rb|rs|go|c|cpp|h|cs|java|css|less|scss|html|xml|sql|sh|ps1|md|markdown|mdx|tex|latex|bib|txt|log|csv|tsv|json|yml|yaml|toml|pdf|png|jpe?g|gif|webp|svg|mp3|wav|m4a|ogg|flac|aac|mp4|webm|mov|mkv|xlsx?|docx?|pptx?|rtf)$/i.test(extension);
  const openerInfo=localTools?localTools.resolveOpenerForFile(file):null;
  const openers=localTools?(localTools.getConfig().apps||[]).filter(a=>a.id==='system'||a.detected).map(a=>({id:a.id,name:a.name,category:a.category})):[];
  const result={
    relative,path:file,root:matchedRoot,scope,name:path.basename(file),line:item.line,bytes:stat.size,ext:extension,canOpen,
    opener:openerInfo?.app?.name||'系统默认关联程序',
    openerId:openerInfo?.app?.id||'system',
    ruleId:openerInfo?.ruleId||'',
    openers,
  };
  if(IMAGE_MIMES[extension]) {
    const grant=media?media.issueGrant(file):null;
    if(stat.size<=6*1024*1024) {
      return {...result,kind:'image',mime:IMAGE_MIMES[extension],data:fs.readFileSync(file).toString('base64'),...(grant?{mediaUrl:grant.url}:{})};
    }
    if(grant) return {...result,kind:'image',mime:IMAGE_MIMES[extension],mediaUrl:grant.url};
    return {...result,kind:'binary'};
  }
  if(extension==='.docx') {
    const docx=parseDocxPreview(file);
    if(docx) return {...result,kind:'docx',docx};
    return {...result,kind:'binary'};
  }
  if(extension==='.xlsx') {
    const xlsx=parseXlsxPreview(file);
    if(xlsx) return {...result,kind:'xlsx',xlsx};
    return {...result,kind:'binary'};
  }
  if(media && /^\.(?:pdf|mp3|wav|m4a|ogg|flac|aac|mp4|webm|mov|mkv|m4v)$/i.test(extension)) {
    try {
      const grant=media.issueGrant(file);
      const mKind=extension==='.pdf'?'pdf':/^\.(?:mp3|wav|m4a|ogg|flac|aac)$/i.test(extension)?'audio':'video';
      return {...result,kind:mKind,mediaUrl:grant.url,mime:grant.mime};
    } catch {}
  }
  const isBinaryExt=/^\.(?:pdf|xlsx?|docx?|pptx?)$/.test(extension);
  if(isBinaryExt||stat.size>1024*1024)return {...result,kind:'binary'};
  const data=fs.readFileSync(file);
  if(data.includes(0))return {...result,kind:'binary'};
  const lines=new TextDecoder('utf-8',{fatal:true}).decode(data).split(/\r?\n/);
  const span=full?1800:220;
  const first=full?0:Math.max(0,Math.min(item.line-1,lines.length-1)-24);
  const last=Math.min(first+span,lines.length);
  const lang=LANG_MAP[extension]||'';
  const kind=extension==='.md'||extension==='.markdown'||extension==='.mdx'?'markdown':(extension==='.csv'||extension==='.tsv')?'csv':lang?'code':'text';
  return {...result,kind,lang,first:first+1,count:lines.length,truncated:last<lines.length||first>0,
    text:lines.slice(first,last).map(v=>v.length>2400?v.slice(0,2400)+'…':v).join('\n')};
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
function runPsDialog(psScript) {
  const encoded=Buffer.from(psScript,'utf16le').toString('base64');
  return exe(path.join(system,'WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-STA','-EncodedCommand',encoded],{windowsHide:true,encoding:'utf8',timeout:180000});
}
export async function pickFolder({multi=false,title='选择项目文件夹'}={}) {
  if(process.platform!=='win32') return {path:'',paths:[]};
  const safeTitle=String(title||'选择项目文件夹').replace(/'/g,"''");
  const flag=multi?'0x200 | 0x20 | 0x40 | 0x800':'0x20 | 0x40 | 0x800';
  const script=`
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$code = @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class TenmorFolderPicker {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialog {}
  [ComImport, Guid("d57c7288-d4ad-4768-be02-9d969532d960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileOpenDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint c, IntPtr rg);
    void SetFileTypeIndex(uint i);
    void GetFileTypeIndex(out uint pi);
    void Advise(IntPtr p, out uint c);
    void Unadvise(uint c);
    void SetOptions(uint fos);
    void GetOptions(out uint pfos);
    void SetDefaultFolder(IShellItem psi);
    void SetFolder(IShellItem psi);
    void GetFolder(out IShellItem ppsi);
    void GetCurrentSelection(out IShellItem ppsi);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
    void GetResult(out IShellItem ppsi);
    void AddPlace(IShellItem psi, int alignment);
    void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
    void Close(int hr);
    void SetClientGuid(ref Guid guid);
    void ClearClientData();
    void SetFilter(IntPtr pFilter);
    void GetResults(out IShellItemArray ppenum);
    void GetSelectedItems(out IShellItemArray ppsai);
  }
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
    void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
    void Compare(IShellItem psi, uint hint, out int piOrder);
  }
  [ComImport, Guid("b63ea76d-1f85-456f-a19c-48159efa858b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemArray {
    void BindToHandler(IntPtr pbc, ref Guid rbhid, ref Guid riid, out IntPtr ppvOut);
    void GetPropertyStore(int Flags, ref Guid riid, out IntPtr ppv);
    void GetPropertyDescriptionList(IntPtr keyType, ref Guid riid, out IntPtr ppv);
    void GetAttributes(int dwAttribFlags, uint sfgaoMask, out uint psfgaoAttribs);
    void GetCount(out uint pdwNumItems);
    void GetItemAt(uint dwIndex, out IShellItem ppsi);
    void EnumItems(out IntPtr ppenumShellItems);
  }
  public static string[] Pick(IntPtr owner, string title, uint options) {
    var dlg = (IFileOpenDialog)new FileOpenDialog();
    dlg.SetOptions(options);
    if (!string.IsNullOrEmpty(title)) dlg.SetTitle(title);
    int hr = dlg.Show(owner);
    if (hr != 0) return new string[0];
    var list = new List<string>();
    IShellItemArray arr;
    dlg.GetResults(out arr);
    uint count;
    arr.GetCount(out count);
    for (uint i = 0; i < count; i++) {
      IShellItem item;
      arr.GetItemAt(i, out item);
      string p;
      item.GetDisplayName(0x80058000, out p);
      if (!string.IsNullOrEmpty(p)) list.Add(p);
    }
    return list.ToArray();
  }
}
"@
Add-Type -TypeDefinition $code -Language CSharp
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
$owner.Opacity = 0
$owner.ShowInTaskbar = $false
$owner.Size = New-Object System.Drawing.Size(1,1)
$owner.Show()
$owner.Activate()
try {
  $res = [TenmorFolderPicker]::Pick($owner.Handle, '${safeTitle}', (${flag}))
  if ($res -and $res.Length -gt 0) { [Console]::Write(($res -join [Environment]::NewLine)) }
} finally {
  $owner.Close()
  $owner.Dispose()
}
`;
  const result=await runPsDialog(script);
  const paths=result.stdout.replace(/^\uFEFF/,'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  return {path:paths[0]||'',paths};
}
export async function pickFiles({multi=true,title='选择本地文件'}={}) {
  if(process.platform!=='win32') return {paths:[]};
  const safeTitle=String(title||'选择本地文件').replace(/'/g,"''");
  const script=`
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
$owner.Opacity = 0
$owner.ShowInTaskbar = $false
$owner.Size = New-Object System.Drawing.Size(1,1)
$owner.Show()
$owner.Activate()
try {
  $dlg = New-Object System.Windows.Forms.OpenFileDialog
  $dlg.Title = '${safeTitle}'
  $dlg.Multiselect = $${multi?'true':'false'}
  $dlg.CheckFileExists = $true
  $dlg.DereferenceLinks = $true
  if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Write(($dlg.FileNames -join [Environment]::NewLine))
  }
} finally {
  $owner.Close()
  $owner.Dispose()
}
`;
  const result=await runPsDialog(script);
  const paths=result.stdout.replace(/^\uFEFF/,'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  return {paths};
}
export function launch(file,args) {
  return new Promise((resolve,reject)=>{
    const p=spawn(file,args,{windowsHide:true,detached:true,stdio:'ignore',shell:false});
    p.once('error',reject);p.once('spawn',()=>{p.unref();resolve({ok:true});});
  });
}
export function openProject(workspace,relative,reveal,{allowExternal=false,extraAllowedDirs=[]}={}) {
  let file='';
  if(allowExternal&&typeof relative==='string'&&path.isAbsolute(relative)) {
    const abs=fs.realpathSync(path.resolve(relative));
    check(fs.statSync(abs).isFile()&&!abs.split(path.sep).includes('.git'),'文件不可用');
    file=abs;
  } else {
    try {
      file=projectFile(workspace,relative);
    } catch(err) {
      for(const dir of extraAllowedDirs||[]) {
        if(!dir||!fs.existsSync(dir)) continue;
        const rel=path.isAbsolute(relative)?path.relative(dir,relative):relative;
        if(!rel.startsWith('..')&&!path.isAbsolute(rel)) {
          try { file=resolveInside(dir,rel); break; } catch {}
        }
      }
      if(!file) throw err;
    }
  }
  if(!reveal) check(/\.(txt|md|log|csv|json|yml|yaml|toml|png|jpe?g|webp|gif|svg|pdf|docx|xlsx|pptx)$/i.test(file),'此类文件支持在文件夹中定位');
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
