// 独立软件外观与发布记录，不参与电机控制。
const themeButton=document.getElementById('themeToggle');
const themeStatus=document.getElementById('appearanceStatus');
function applyTheme(theme){document.documentElement.dataset.theme=theme;themeButton.textContent=theme==='light'?'☾ 深色':'☀ 浅色';themeButton.setAttribute('aria-label',theme==='light'?'切换到深色主题':'切换到浅色主题');}
themeButton.disabled=true;
try{const response=await fetch('/api/appearance');if(!response.ok)throw Error();applyTheme((await response.json()).theme);}catch{applyTheme('dark');themeStatus.textContent='外观设置读取失败，可重新选择主题。';}finally{themeButton.disabled=false;}
themeButton.addEventListener('click',async()=>{
  const previous=document.documentElement.dataset.theme,theme=previous==='light'?'dark':'light';applyTheme(theme);themeButton.disabled=true;
  try{const response=await fetch('/api/appearance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({theme})});if(!response.ok)throw Error();themeStatus.textContent='';}
  catch{applyTheme(previous);themeStatus.textContent='主题保存失败，请重试。';}finally{themeButton.disabled=false;}
});
const dialog=document.getElementById('releaseDialog'),list=document.getElementById('releaseList');
document.getElementById('releaseClose').addEventListener('click',()=>dialog.close());
dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
let releaseInfo;
function renderReleases(kind){
  list.replaceChildren();
  const note=document.createElement('p');note.className='release-note';note.textContent=kind==='panel'?'以下为电机面板的历史记录，历史参数不代表当前配置。当前配套固件 1.17.3：低电平使能、高电平脱机，使能后至少等待 300 ms。':'独立软件版本与电机面板、固件版本分别管理；早期未保留的记录不补造。';list.append(note);
  for(const item of kind==='panel'?releaseInfo.panelReleases:releaseInfo.releases){
    const article=document.createElement('article'),heading=document.createElement('h3'),date=document.createElement('p'),ul=document.createElement('ul');heading.textContent=`v${item.version} · ${item.title}`;date.className='release-date';date.textContent=item.date||'发布日期未留存';for(const change of item.changes){const li=document.createElement('li');li.textContent=change;ul.append(li);}article.append(heading,date,ul);list.append(article);
  }
  for(const button of document.querySelectorAll('[data-release-kind]'))button.setAttribute('aria-pressed',String(button.dataset.releaseKind===kind));
}
document.getElementById('releaseOpen').addEventListener('click',async()=>{
  dialog.showModal();list.textContent='正在读取版本说明…';
  try{const response=await fetch('/release-info.json');if(!response.ok)throw Error();releaseInfo=await response.json();renderReleases('desktop');}catch{list.textContent='版本说明读取失败，请关闭后重试。';}
});
for(const button of document.querySelectorAll('[data-release-kind]'))button.addEventListener('click',()=>{if(releaseInfo)renderReleases(button.dataset.releaseKind);});
