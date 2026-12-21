import {$,$$,act,h,row,I,B,bytes,empty,base,when,textInput} from './kit.js';
export function mountFiles(s) {
 const picker=$('#picker');
 const destination=to=>({to,room:s.id,task:to==='compose'?'':s.taskId,request:to==='extra'?s.detail?.request?.id:''});
 const current=p=>(!p.room||p.room===s.id)&&(p.to==='compose'||!!p.task&&p.task===s.taskId)&&
   (p.to!=='extra'||!!p.request&&p.request===s.detail?.request?.id);
 const checkDestination=p=>{if(!current(p))throw Error('添加位置已切换，未附加文件，请在原位置重新选择');};
 const choose=where=>{s.attachTo=destination(where);picker.value='';picker.click();};
 s.taskChips=()=>{
   const n=$('#task-files');if(n)n.innerHTML=s.taskFiles.map(a=>B('detach-task','X','移除材料',a.id,'chip',a.name)).join('');
 };
 s.addMaterial=async (material,relative,to='compose',where=destination(to))=>{
   checkDestination(where);
   await s.ensure();const id=s.id;
   if(!where.room)where.room=id;
   checkDestination(where);
   const meta=await s.api('attach',{id,relative,material});
   checkDestination(where);
   const items=to==='task'?s.taskFiles:to==='extra'?s.extra:s.files;
   if(!items.some(v=>v.hash===meta.hash&&v.name===meta.name))items.push(meta);
   if(to==='task')s.taskChips();
   else if(to==='extra')s.drawPanel();
   else{s.draft();s.compose();}
 };
 s.acceptFiles=async(files,to='compose',where=destination(to))=>{
   checkDestination(where);
   if(!where.room){await s.ensure();where.room=s.id;}
   for(const file of files) {
     if(file.size>8*1024*1024)throw Error('每个附件最大 8 MB');
     const binary=/^(image\/(png|jpeg|gif|webp)|application\/pdf)$/.test(file.type);
     const item={name:file.name,kind:binary?file.type==='application/pdf'?'pdf':'image':'text'};
     if(binary) {
       const data=await new Promise((ok,fail)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=()=>fail(reader.error);reader.readAsDataURL(file);});
       item.data=data.split(',')[1];item.mime=file.type;
     } else {
       if(file.size>1048576)throw Error('文本文件最大 1 MB');
       item.text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
     }
     await s.addMaterial(item,undefined,to,where);
   }
 };
 picker.addEventListener('change',()=>s.acceptFiles([...picker.files],s.attachTo?.to||'compose',s.attachTo).catch(s.fail));
 s.listDialog=(name,title,placeholder,draw)=>{
   s.dialog(name,title,`<div class="search-box">${I('Search',16)}${textInput('query',placeholder)}</div><div id="results"></div>`,{focus:'#query'});
   const q=$('#query'),result=$('#results');
   let version=0;
   const refresh=async()=>{
    const n=++version;
    const html=await draw(q.value.trim().toLowerCase());
    if(n===version)result.innerHTML=html||empty('Search','没有匹配的结果');
   };
   q.oninput=()=>refresh().catch(s.fail);refresh().catch(s.fail);
 };
 Object.assign(s.a,{
   'open-ref':async ref=>{
     if(s.openFileInSidebar) return s.openFileInSidebar(ref);
     const id=s.id;
     const info=await s.api('reference',{id,ref});
     if(id!==s.id)return;
     const file=info.relative,show=info.text!=null;
     const rows=show?info.text.split('\n').map((text,i)=>{
       const line=info.first+i;
       return `<div class="source-line${line===info.line?' line-selected':''}"><span>${line}</span><code>${h(text)||' '}</code></div>`;
     }).join(''):'';
     const status=show?(info.line>info.count?'链接中的行号超出文件范围 · ':'')+'共 '+info.count+' 行':'此文件无法内嵌预览，可在文件夹中定位。';
     s.dialog('ref-preview',info.name,`<div class="source-path">${h(file)} ${B('copy-path','Copy','复制项目相对路径',file,'tiny')}</div>
       <p class="hint">${h(status)}</p>${show?'<div class="source-lines scroll">'+rows+'</div>':''}
       <div class="buttons">${B('locate','FolderOpen','在文件夹中显示',file,'compact','定位文件')}${info.canOpen?B('open-file','ExternalLink','打开文件',file,'primary','打开文件'):''}</div>`,{extra:!!s.modal});
     $('.ref-preview .line-selected')?.scrollIntoView({block:'center'});
   },
   'copy-path':file=>s.copy(file),
   add:(_,el)=>s.pop(el,row('upload','Paperclip','添加文件或图片')+row('project-files','FolderOpen','从项目选择')+
    row('snippet','CodeXml','粘贴文本或 Diff')+row('diff','FileDiff','查看并附加变更')+'<hr>'+
    row('skills','Sparkles','本地技能')+row('references','History','引用历史会话')+row('mention-menu','AtSign','提及成员')+'<hr>'+
    row('memo','StickyNote',s.memo?'返回群聊':'切换到备忘')),
   upload:()=>choose('compose'),'task-attach':()=>choose('task'),extra:()=>choose('extra'),
   detach:id=>{s.files=s.files.filter(a=>a.id!==id);s.draft();s.compose();},
   'detach-task':id=>{s.taskFiles=s.taskFiles.filter(a=>a.id!==id);s.taskChips();},
   'project-files':async()=>{
    await s.ensure();
    s.listDialog('file-search','从项目选择','搜索文件名',async query=>(await s.api('files',{id:s.id,query})).map(f=>row('pick-file','File',f.path,f.path)).join(''));
   },
   'pick-file':async v=>{await s.addMaterial(undefined,v);s.closeAll();$('#composer').focus();},
   preview:async attachment=>{
     const a=await s.api('preview',{id:s.id,attachment});
     s.dialog('preview',a.name,`<p class="hint">${bytes(a.bytes)}</p>${a.kind==='image'?'<img alt="附件" src="data:'+h(a.mime)+';base64,'+h(a.data)+'">':a.kind==='pdf'?'<p>PDF 将作为文件发送，请先在本地核对原件。</p>':'<pre>'+h(a.text)+'</pre>'}`,{extra:!!s.modal});
   },
   skills:async()=>{
    s.skills=await s.api('skills');
    s.listDialog('skill-list','本地技能','搜索技能',q=>s.skills.filter(v=>(v.name+' '+v.description).toLowerCase().includes(q)).map(v=>row('skill','Sparkles',v.name,v.id,'<small class="clip">'+h(v.source)+'</small>')).join(''));
   },
   skill:v=>{
     const c=s.skills.find(x=>x.id===v);
     s.closeAll();
     s.insert('使用 $'+c.name+' 技能，');
   },
   references:()=>s.listDialog('reference','引用历史会话','按会话标题搜索',q=>s.threads.filter(t=>t.thread_id!==s.id&&t.title.toLowerCase().includes(q)).map(t=>row('reference','History',t.title,t.thread_id)).join('')),
   reference:async id=>{
    const r=await s.api('room',{id});
    s.reference=r;
    s.dialog('references','选择要引用的消息',`<p class="hint">仅将勾选的内容作为附件加入当前会话。</p>${r.messages.map((m,i)=>`<label class="history-select"><input name="references" type="checkbox" value="${i}"><div><b>${h(m.display_name||m.sender)}</b> · ${h(when(m.timestamp))}<p>${h(m.summary)}</p></div></label>`).join('')}<div class="buttons">${B('use-ref','Check','确定引用','','primary','确定引用')}</div>`);
   },
   'use-ref':async()=>{
    const lines=$$('input[name=references]:checked').map(n=>s.reference.messages[n.value].summary);
    if(!lines.length)return s.notice('请先选择需要引用的消息');
    await s.addMaterial({kind:'reference',name:s.reference.thread.title+'.txt',text:lines.join('\n\n')});s.closeAll();
   },
   snippet:()=>s.dialog('snippet','添加文本或 Diff',`<textarea id="snippet" rows="9" placeholder="仅粘贴要共享的内容"></textarea><div class="buttons">${B('use-text','Plus','添加文本','','primary','添加文本')}</div>`,{focus:'#snippet'}),
   'use-text':async()=>{
     const text=$('#snippet').value;
     if(!text.trim())return;
     const diff=/^(diff --git|@@|--- )/m.test(text);
     await s.addMaterial({kind:diff?'diff':'text',name:diff?'变更.diff':'文本片段.txt',text});
     s.closeAll();
   }
 });
}
