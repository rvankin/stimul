const tabs=document.querySelectorAll('.tablist button'), panels=document.querySelectorAll('.detail'), lang=document.querySelector('a.lang')
const steps=['program','gym','result'], alternate=lang.getAttribute('href')
function choose(i){
 tabs.forEach((b,j)=>{ b.setAttribute('aria-pressed',j===i); panels[j].hidden=j!==i })
 lang.href=alternate+(i?'?step='+steps[i]:'')
}
tabs.forEach((b,i)=>b.onclick=()=>{
 choose(i)
 const next=new URL(location.href)
 if(i) next.searchParams.set('step',steps[i]);else next.searchParams.delete('step')
 history.replaceState(null,'',next)
})
choose(Math.max(0,steps.indexOf(new URLSearchParams(location.search).get('step'))))


const box=document.querySelector('.lightbox'),image=box.querySelector('img')
for(const shot of document.querySelectorAll('.photograph button'))shot.onclick=()=>{
 const screen=shot.querySelector('img')
 image.src=screen.src
 image.alt=shot.closest('.photograph').getAttribute('aria-label')
 image.className=shot.classList.contains('phone')?'handset':'wrist'
 box.querySelector('b').textContent=screen.alt
 box.showModal()
}
box.onclick=e=>{if(e.target===box)box.close()}
