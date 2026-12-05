// 保留主工具同款标志、两点一秒渐入及六百毫秒淡出，不加载其他板块。
(()=>{const splash=document.getElementById('jefStartup');if(!splash)return;let finished=false;const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
function end(){if(finished)return;finished=true;splash.classList.add('leaving');setTimeout(()=>{splash.hidden=true;splash.remove();},reduced?0:600);}
const timer=setTimeout(end,reduced?100:2100);document.getElementById('jefStartupSkip')?.addEventListener('click',()=>{clearTimeout(timer);end();});window.addEventListener('pageshow',e=>{if(e.persisted)end();});})();
