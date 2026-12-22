let observer
export function plot(box,row,price){
  observer?.disconnect()
  function draw(){
    const a=row.history,w=box.clientWidth||620,h=w<420?190:innerWidth<=930?205:245
    const min=row.low,max=row.high,margin=(max-min)*.12||.001
    const lo=min-margin,hi=max+margin
    const p=52,span=w-p-14,top=15,base=h-34
    const X=i=>p+span*(a.length===1?0.5:i/(a.length-1))
    const Y=n=>top+(hi-n)*(base-top)/(hi-lo)
    const line=a.map((v,i)=>(i?'L':'M')+X(i)+' '+Y(v.rate)).join(' ')
    const end=X(a.length-1),y=Y(a.at(-1).rate)
    let grid=''
    for(let i=0;i<=4;i++){
      const n=hi-(hi-lo)*i/4,v=Y(n)
      grid+='<line x1="'+p+'" x2="'+(w-14)+'" y1="'+v+'" y2="'+v+'" stroke="#e0e9ec" stroke-dasharray="4 3"/><text x="0" y="'+(v+4)+'">'+price(n,row.currency)+'</text>'
    }
    const count=Math.min(w<450?4:6,a.length)
    for(let i=0;i<count;i++){
      const j=Math.round(i*(a.length-1)/Math.max(1,count-1))
      grid+='<text y="'+(h-10)+'" x="'+X(j)+'" text-anchor="middle">'+a[j].date.slice(5)+'</text>'
    }
    box.innerHTML='<svg role="img" aria-label="'+row.currency+' 兑人民币日度参考价走势" class="chart" viewBox="0 0 '+w+' '+h+'"><defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#08a58d" stop-opacity=".24"/><stop offset="1" stop-color="#08a58d" stop-opacity=".015"/></linearGradient></defs>'+grid+
      '<path d="'+line+' L'+end+' '+base+' L'+X(0)+' '+base+' Z" fill="url(#shade)"/><path d="'+line+'" stroke="#008777" fill="none" stroke-width="2.3" stroke-linejoin="round"/><g class="cursor"><line id="vLine" x1="'+end+'" x2="'+end+'" y1="'+top+'" y2="'+base+'" stroke="#549c95" stroke-dasharray="3 3" opacity="0"/><circle cx="'+end+'" cy="'+y+'" r="5" fill="#008777" stroke="white" stroke-width="2"/></g></svg><div class="tip" hidden></div>'
    const svg=box.querySelector('svg'),tip=box.querySelector('.tip'),vLine=box.querySelector('line#vLine'),point=svg.querySelector('circle')
    const focus=i=>{
      const on=i!=null
      if(!on)i=a.length-1
      point.setAttribute('cx',X(i));point.setAttribute('cy',Y(a[i].rate))
      tip.hidden=!on
      vLine.setAttribute('opacity',on?'1':'0')
      if(on){
        vLine.setAttribute('x1',X(i));vLine.setAttribute('x2',X(i))
        tip.textContent=a[i].date+'   '+price(a[i].rate,row.currency)
        tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,X(i)-tip.offsetWidth/2))+'px'
      }
    }
    svg.onpointermove=e=>focus(Math.max(0,Math.min(a.length-1,Math.round((e.offsetX-p)*(a.length-1)/span))))
    svg.onpointerleave=()=>focus(null)
  }
  draw();observer=new ResizeObserver(draw);observer.observe(box)
}
