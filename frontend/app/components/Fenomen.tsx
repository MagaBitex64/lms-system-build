'use client'

import * as React from "react"
import "./fenomen-hero.css"
import type { HeroConfig, Stat } from "@/lib/landing"
const logoUrl = "/fenomen-hero/fenomen.jpg"
import {motion, useReducedMotion} from "framer-motion"
interface Props {style?:React.CSSProperties; logo?:{src:string}; description?:string; title?:string; second?:string; accent?:string; trial?:string; login?:string; mobile?:boolean; onThemeChange?:(dark:boolean)=>void;config?:HeroConfig;stats?:Stat[];hideHero?:boolean;darkOverride?:boolean;hiddenSections?:string[]}

const statistics = [
  { value: 3000, suffix: "+", label: "Түлек" },
  { value: 120, suffix: "+", label: "Орташа ҰБТ балы" },
  { value: 10, suffix: " жыл", label: "Тәжірибе" },
]

function HeroStatistics({items=statistics}:{items?: { value:number; suffix:string; label:string }[]}) {
  const [progress, setProgress] = React.useState(0)
  React.useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
    let frame = 0
    const start = () => {
      cancelAnimationFrame(frame)
      if (preference.matches) {
        setProgress(1)
        return
      }
      const startTime = performance.now()
      const tick = (now: number) => {
        const elapsed = Math.min(1, (now - startTime) / 1200)
        setProgress(1 - (1 - elapsed) ** 3)
        if (elapsed < 1) frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }
    start()
    preference.addEventListener("change", start)
    return () => {
      cancelAnimationFrame(frame)
      preference.removeEventListener("change", start)
    }
  }, [])
  if(!items.length)return null
  return (
    <dl className="fenomen-hero-stats">
      {items.map(({ value, suffix, label },index) => (
        <div key={index}>
          <dt>{label}</dt>
          <dd>
            <span aria-hidden="true">{Math.round(value * progress)}{suffix}</span>
            <span className="sr-only">{value}{suffix}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

export default function Fenomen({style,logo={src:logoUrl},description="Бейнесабақтар, апталық сынақ тесттері және мұғалімнің қолдауы — бәрі бір платформада.",title="ҰБТ-ға онлайн",second="дайындық",accent="#FFD12A",trial="#contact",login="/login",mobile=false,onThemeChange,config,stats,hideHero,darkOverride,hiddenSections=[]}:Props){
title=config?.title??title;second=config?.second??second;description=config?.description??description
const ref=React.useRef<HTMLDivElement>(null)
const [compact,setCompact]=React.useState(false)
const [phone,setPhone]=React.useState(mobile)
const [menu,show]=React.useState(false)
const reduced=useReducedMotion()
const still=false || reduced
React.useEffect(()=>{const el=ref.current;if(!el)return
const obs=new ResizeObserver(([v])=>{setPhone(v.contentRect.width<960);setCompact(v.contentRect.width<370)});obs.observe(el);return ()=>obs.disconnect()},[])
const canvas=false
const [night,setNight]=React.useState(false)
const dark=darkOverride??night
React.useEffect(()=>{if(darkOverride===undefined)onThemeChange?.(night)},[night,onThemeChange,darkOverride])
const themeKey="fenomen.theme.v1"
React.useEffect(()=>{
 if(canvas||darkOverride!==undefined)return
 try{setNight(window.localStorage.getItem(themeKey)==="dark")}catch{}
},[canvas,darkOverride])
function switchTheme(){
 const next=!dark
 setNight(next)
 if(darkOverride!==undefined){onThemeChange?.(next);return}
 try{window.localStorage.setItem(themeKey,next?"dark":"light")}catch{}
}
const ink=dark?"#FFFFFF":"#062F43"
const blue=dark?"#FFFFFF":"#00597B"
const line=dark?"1px solid #8CA9BA":"1px solid #00597B"
const ease=still?"none":"color .28s, background-color .28s, border-color .28s"
const base:React.CSSProperties={font:"inherit",fontSize:15,fontWeight:500,cursor:"pointer",background:"none",border:0,color:ink,transition:ease,textDecoration:"none",padding:"12px 0",display:"inline-flex",alignItems:"center",justifyContent:"center"}
const cta:React.CSSProperties={...base,borderRadius:13,padding:"0 30px",background:accent,color:"#002D40",height:56,fontWeight:700,fontSize:17}
const row:React.CSSProperties={display:"flex",alignItems:"center",justifyContent:"space-between"}
const dialog=React.useRef<HTMLDialogElement>(null)
const [index,setIndex]=React.useState(0)
const lessons=[
{subject:"Математика",topic:"Арифметикалық прогрессия",formula:"aₙ = a₁ + (n − 1)d",intro:"Тізбектің әрбір келесі мүшесі алдыңғысына бірдей сан қосу арқылы табылады. Осы санды d деп белгілейміз.",example:"4, 7, 10, … тізбегінің оныншы мүшесін табайық. Бірінші мүше 4-ке, ал айырмасы 3-ке тең. Оныншы мүшеге жету үшін 3-ті тоғыз рет қосамыз.",answer:"a₁₀ = 4 + 9 × 3 = 31"},
{subject:"Физика",topic:"Орташа жылдамдық",formula:"v = s / t",intro:"Орташа жылдамдықты табу үшін жүрілген толық жолды оған кеткен жалпы уақытқа бөлеміз.",example:"Велосипедші 12 км жолды 30 минутта жүріп өтті. Жылдамдықты км/сағ түрінде табу үшін алдымен минутты сағатқа айналдырамыз. 30 минут — 0,5 сағат.",answer:"12 / 0,5 = 24 км/сағ"},
{subject:"Информатика",topic:"Екілік санау жүйесі",formula:"1011₂ = 11₁₀",intro:"Екілік жүйеде тек 0 мен 1 қолданылады. Оң жақтан бастап әр разрядтың мәні екі есе өседі.",example:"1011 санын ондық жүйеге ауыстырайық. Солдан оңға қарай разрядтардың мәндері 8, 4, 2 және 1. Тек 1 тұрған разрядтарды қосамыз.",answer:"8 + 0 + 2 + 1 = 11"}]
const lesson=lessons[index]
function jump(e:React.MouseEvent<HTMLAnchorElement>){e.preventDefault();show(false);document.getElementById("courses")?.scrollIntoView({behavior:reduced?"auto":"smooth"})}
const links=[["Курстар","courses"],["Нәтижелер","results"],["Мұғалімдер","teachers"],["Біз туралы","branch"]].filter(([,id])=>!hiddenSections.includes(id)).map(([name,id])=><a key={id} onClick={()=>show(false)} href={"#"+id} onClickCapture={id==="courses"?jump:undefined} style={{...base,fontWeight:550}}>{name}</a>)
const cover:React.CSSProperties={position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none"}

const enter=(delay:number)=>({initial:still?false:{opacity:0,y:22},animate:{opacity:1,y:0},transition:{duration:.68,delay,ease:"easeOut" as const}})
const [manual,setManual]=React.useState<boolean|null>(null)
const [limited,limit]=React.useState(false)
React.useEffect(()=>{
 const preference=window.matchMedia("(prefers-reduced-motion: reduce)")
 const update=()=>limit(preference.matches)
 update()
 preference.addEventListener("change",update)
 return ()=>preference.removeEventListener("change",update)
},[])
const paused=manual??limited
const clock=React.useRef(0)
const reel=React.useRef<SVGGElement>(null)
const badges=React.useRef<SVGGElement>(null)
const rear=React.useRef<SVGGElement>(null)
function orbit(i:number,ms:number){
 const turns=ms/18000+i/4
 const angle=turns*2*Math.PI
 const depth=Math.cos(angle),side=Math.sin(angle)
 const scale=.875+.205*depth
 const x=282+196*side
 const y=214+101*depth-19*side
 const transform="translate("+x+" "+y+") scale("+scale+") translate(-93 -38)"
 const sideIndex=(Math.floor(turns+.5)+2)%2
 return {front:depth>=0,transform,alpha:depth>=0?1:1+.3*depth,offset:"translate(0 "+(-76*sideIndex)+")"}
}
const stamp=React.useId().replace(/:/g,"")
const id=(key:string)=>"url(#"+stamp+key+")"
React.useEffect(()=>{
 if(paused||!reel.current||!badges.current||!rear.current)return
 const film=reel.current
 const layers=[rear.current,badges.current].map(layer=>Array.from(layer.children).map(item=>({item,strip:item.querySelector("[data-strip]")})))
 let frame=0,last=0
 const animate=(time:number)=>{
 const dt=last?Math.min(55,time-last):0
 last=time
 
 clock.current+=dt
 const elapsed=clock.current
 const t=elapsed/3000, step=Math.floor(t), part=Math.min(1,Math.max(0,(t-step)/.49))
 const shift=step+part*part*(3-2*part)
 film.setAttribute("transform","translate(0 "+(-126*(shift%4))+")")
 for(let k=0;k<4;k++){
 const p=orbit(k,elapsed)
 for(let layer=0;layer<2;layer++){
 const {item,strip}=layers[layer][k]
 const visible=p.front===(layer===1)
 item.setAttribute("visibility",visible?"visible":"hidden")
 if(!visible)continue
 item.setAttribute("transform",p.transform)
 item.setAttribute("opacity",String(p.alpha))
 strip?.setAttribute("transform",p.offset)
 }
 }
 frame=requestAnimationFrame(animate)
 }
 frame=requestAnimationFrame(animate)
 return ()=>cancelAnimationFrame(frame)
},[paused,phone])
const features=config?.features??[["7 күн","тегін оқу"],["Онлайн","кез келген жерде"],["Апта сайын","сынақ тесті"],["Бейнесабақ","өз қарқыныңмен"],["Мұғалім","қолдауы"],["Сынақ тесті","біліміңді тексер"]]
const orbitLayer=(front:boolean)=><g ref={front?badges:rear} data-orbit-layer={front?"front":"rear"} pointerEvents="none">
{[0,1,2,3].map(i=>{
const p=orbit(i,clock.current)
return <g key={i} visibility={front===p.front?"visible":"hidden"} transform={p.transform} opacity={p.alpha}>
<rect width="186" height="76" rx="17" style={{filter:"drop-shadow(0px 9px 14px rgba(0,40,63,.14))"}} fill={dark?"#11334b":"#fff"} stroke={dark?"#325266":"#e7f1f6"}/>
<g clipPath={id("slot")}><g data-strip="1" transform={p.offset}>
{[0,1].map(k=>{
const j=[[0,3],[1,1],[2,5],[4,4]][i][k]
const [title,sub]=features[j]
return <g key={k} transform={"translate(0 "+k*76+")"}>
<rect x="12" y="17" width="42" height="42" rx="12" fill={["#fff3c0","#dff3ff","#dbf7ed"][i%3]}/>
<g transform="translate(21 26)" stroke={["#946300","#006397","#08785b"][i%3]} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
{j===3?<><circle cx="12" cy="12" r="10"/><path d="M10 8L16 12 10 16Z"/></>:j===4?<><circle cx="12" cy="7" r="4"/><path d="M3 21Q3 14 12 14T21 21"/></>:j===0?<><rect x="2" y="5" width="20" height="17" rx="4"/><path d="M7 2V7M17 2V7M2 10H22M9 16l2 2 4-5"/></>:j===1?<><circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.5" ry="10"/><path d="M2 12H22"/></>:<><path d="M2 6Q7 4 12 8Q17 4 22 6V20Q17 18 12 21Q7 18 2 20ZM12 8V21"/></>}
</g>
<text x="64" y="34" fontSize={title.length>9?17:21} fontWeight="750" letterSpacing="-.6" fill={ink}>{title}</text>
<text x="64" y="54" fontSize="13" fontWeight="500" fill={dark?"#bfd9e6":"#456075"}>{sub}</text>
</g>})}</g></g>

</g>})}</g>
const device=<motion.div {...enter(.1)} className="fenomen-hero-device" style={{position:"relative",aspectRatio:"560 / 512",isolation:"isolate"}}>
<div style={{...cover,background:dark?"radial-gradient(ellipse,#1483a255,transparent 66%)":"radial-gradient(ellipse,#99dcf8a8,transparent 69%)"}}/>
<svg viewBox="0 0 560 512" width="100%" height="100%" style={{position:"relative",overflow:"visible"}} role="img" aria-label="Fenomen сабақтарының үлгісі">
<defs>

<linearGradient id={stamp+"steel"} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#838d99"/><stop offset=".11" stopColor="#343c4b"/><stop offset=".36" stopColor="#bfc8d0"/><stop offset=".76" stopColor="#4b5865"/><stop offset=".95" stopColor="#101825"/><stop offset="1" stopColor="#828a92"/></linearGradient>
<linearGradient id={stamp+"screen"} x1="0" y1="0" x2=".7" y2="1"><stop stopColor="#063755"/><stop offset=".45" stopColor="#081f36"/><stop offset="1" stopColor="#04101e"/></linearGradient>
<filter id={stamp+"blur"} x="-80%" y="-200%" width="260%" height="500%"><feGaussianBlur stdDeviation="14"/></filter>
<clipPath id={stamp+"film"}><rect x="11" y="101" width="208" height="253"/></clipPath>
<clipPath id={stamp+"slot"}><rect x="0" y="0" width="186" height="76" rx="17"/></clipPath>
</defs>
<ellipse cx="267" cy="477" rx="113" ry="13" fill="#003047" opacity=".35" filter={id("blur")}/>
{orbitLayer(false)}
<g style={{transformOrigin:"276px 254px",transform:"perspective(1050px) rotateZ(7deg) rotateX(13deg) rotateY(-23deg)",filter:"drop-shadow(9px 20px 17px rgba(0,26,47,.23))"}}>
<g transform="translate(161 19)">
<rect x="11" y="5" width="232" height="466" rx="39" fill={id("steel")} stroke="#515862" strokeWidth="1.2"/>
<path d="M233 46l10 5M233 399l10 5" stroke="#232d39" strokeWidth="4"/>
<rect x="237" y="134" width="5" height="57" rx="2.5" fill="#66727e" stroke="#303945"/>
<path d="M76 468h22m13 0h21m13 0h22" stroke="#151e28" strokeWidth="3" strokeLinecap="round"/>
<rect width="233" height="466" rx="39" fill="#05070b" stroke={id("steel")} strokeWidth="3"/>
<rect x="8" y="8" width="217" height="450" rx="32" fill={id("screen")}/>
<rect x="79" y="14" width="76" height="19" rx="10" fill="#010409"/>
<g fill="white" fontWeight="650" fontSize="10"><text x="31" y="28">9:41</text><text x="167" y="28">5G</text><rect x="187" y="21" width="17" height="8" rx="2"/><rect x="205" y="23" width="2" height="4" rx="1"/></g>
<text x="116" y="61" textAnchor="middle" fontSize="16" letterSpacing="1.6" fontWeight="800" fill="white">FENOMEN</text>
<text x="116" y="84" textAnchor="middle" fontSize="13" fill="#bce8fa">Математика · үлгі</text>
<g clipPath={id("film")}>
<g ref={reel} data-phone-reel="true" transform={`translate(0 ${-126*((Math.floor(clock.current/3000)+Math.min(1,(clock.current/3000%1)/.49)**2*(3-2*Math.min(1,(clock.current/3000%1)/.49)))%4)})`}>
{Array.from({length:8},(_,k)=>{
const j=k%4, x=[65,156,65,156][j], left=x===65
return <g key={k} transform={"translate(0 "+(k*126+153)+")"}>
<path d={left?"M156 -126 C156 -54 65 -70 65 0":"M65 -126 C65 -54 156 -70 156 0"} fill="none" stroke="#60dafa" strokeWidth="2" strokeDasharray="5 5" opacity=".62"/>
<circle cx={x} r="33" fill={j%2?"#FFCF29":"#26C4F8"} opacity=".11"/>
<circle cx={x} r="25" fill="none" stroke={j%2?accent:"#62dbff"} opacity=".7"/>
<circle cx={x} r="19" fill={j%2?accent:"#36c9fa"}/>
<path transform={"translate("+x+" 0)"} d="M-4 -7L7 0 -4 7Z" fill="#042236"/>
<text x={left?106:114} y="-3" textAnchor={left?"start":"end"} fontWeight="700" fontSize="15" fill="#fff">{j+1}-апта</text>
<text x={left?106:114} y="16" textAnchor={left?"start":"end"} fontSize="11" fill="#b2d9e8">{["Сандар","Алгебра","Функциялар","Геометрия"][j]}</text>
</g>})}
</g></g>
<rect x="24" y="369" width="185" height="46" rx="12" fill={accent}/>
<text x="116" y="397" textAnchor="middle" fill="#002b3a" fontSize="14" fontWeight="750">Сабақты бастау</text>
<rect x="78" y="444" width="77" height="4" rx="2" fill="white"/>
</g></g>
{orbitLayer(true)}
</svg>
<button type="button" onClick={()=>{setIndex(0);dialog.current?.showModal()}} aria-label="Үлгі сабақты ашу" className="fenomen-hero-lesson-button" style={{position:"absolute",left:"31%",top:"72%",width:"29%",height:"11%",background:"transparent",cursor:"pointer",border:0}}/>
{<button type="button" onClick={()=>setManual(!paused)} aria-label={paused?"Анимацияны жалғастыру":"Анимацияны тоқтату"} className="fenomen-hero-pause" style={{...base,position:"absolute",bottom:0,right:0,width:phone?34:44,height:phone?34:44,borderRadius:"50%",border:line,padding:0,background:dark?"#103047":"#ffffffd9"}}>{paused?<svg width="18" height="18" viewBox="0 0 18 18"><path fill="currentColor" d="M4 2L16 9 4 16Z"/></svg>:<svg width="18" height="18" viewBox="0 0 18 18"><path stroke="currentColor" strokeWidth="3" d="M6 2V16M12 2V16"/></svg>}</button>}
</motion.div>
const gallery=device

return <div id="top" className="fenomen-hero" data-theme={dark?"dark":"light"} ref={ref} onKeyDown={e=>{if(e.key==="Escape"){show(false)}}} style={{...style,containerType:darkOverride!==undefined?"inline-size":undefined,fontFamily:"Fenomen Inter,Arial,sans-serif",color:ink,transition:ease,background:dark?(phone?"radial-gradient(ellipse at 50% 24%, #00597b88, transparent 48%), #040E17":"radial-gradient(ellipse at 80% 52%,#00597b88,transparent 55%), #040E17"):"linear-gradient(155deg,#FFFFFF 10%,#F7FBFD 58%,#E2F2F9 100%)",position:"relative"}}>
<div className="fenomen-hero-inner">
<header style={{...row,borderBottom:dark?"1px solid #ffffff21":"1px solid #D9E8EE",paddingBottom:phone?6:14}}>
<a href="/" style={{...base,padding:0,gap:compact?6:phone?9:13,justifyContent:"flex-start",textAlign:"left",whiteSpace:"nowrap"}}>
<img src={logo?.src} alt="" width={phone?42:56} height={phone?42:56} style={{background:"#00597B",borderRadius:phone?10:13}}/>
<span style={{display:"grid",gap:phone?4:5,fontFamily:"Fenomen Inter,Arial,sans-serif"}}>
<span style={{color:dark?"#FFFFFF":"#0A1F28",fontSize:phone?16:20,fontWeight:750,letterSpacing:".065em",lineHeight:1.1}}>FENOMEN</span>
<span style={{color:dark?"#BBD4E3":"#46667B",fontSize:compact?10:phone?11:13,fontWeight:400,letterSpacing:".005em",lineHeight:1.15}}>ҰБТ-ға дайындық мектебі</span>
</span></a>
{!phone&&<nav style={{...row,gap:"2.7vw"}}>{links}</nav>}
<div style={{...row,gap:phone?3:15}}>
<button type="button" title={dark?"Жарық режим":"Қараңғы режим"} aria-label="Қараңғы режим" aria-pressed={dark} onClick={switchTheme} style={{...base,width:compact?36:44,height:44,padding:0,color:blue,borderRadius:"50%",background:dark?"#ffffff14":"#00597B0D"}}>
<motion.svg key={String(dark)} initial={still?false:{rotate:-45,scale:.72}} animate={{rotate:0,scale:1}} width="21" height="21" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke={dark?accent:"currentColor"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
{dark?<><circle cx="12" cy="12" r="4.4"/>{Array.from({length:8},(_,i)=><path key={i} d="M12 1V3.4" transform={"rotate("+45*i+" 12 12)"}/>)}</>:<path d="M21 13A9 9 0 1 1 11 3a7.6 7.6 0 0 0 10 10Z"/>}
</motion.svg></button>{!compact&&<a href={login} style={{...base,border:line,borderRadius:7,padding:phone?"0 12px":"0 25px",height:42}}>Кіру</a>}
{phone&&<button aria-label="Мәзір" aria-expanded={menu} onClick={()=>show(!menu)} style={{...base,width:36,height:44,fontSize:23}}>{menu?"×":"☰"}</button>}</div></header>
{phone&&menu&&<nav style={{position:"absolute",zIndex:3,top:64,left:16,right:16,padding:16,display:"grid",borderRadius:15,background:dark?"#002D40":"#fff",boxShadow:"0 14px 44px #002D4026"}}>{links}{compact&&<a style={base} href={login}>Кіру</a>}</nav>}
{!hideHero&&<section className="fenomen-hero-content" aria-label="ҰБТ-ға онлайн дайындық" style={{...row,flexDirection:phone?"column":"row",gap:phone?10:0,justifyContent:phone?"center":"space-between"}} onClick={()=>show(false)}>
{phone&&gallery}
<div style={{width:phone?"100%":"48%",textAlign:phone?"center":"left"}}>
<motion.h1 {...enter(.12)} style={{fontSize:phone?(darkOverride!==undefined?"min(10.45cqw,61px)":"min(10.45vw,61px)"):"min(5.88vw,103px)",lineHeight:1.08,letterSpacing:"-.052em",fontWeight:715,color:ink,transition:ease,margin:0}}>{title}<br/><span style={{color:dark?"#87D6F3":blue,transition:ease}}>{second}</span></motion.h1>
<motion.p {...enter(.22)} style={{fontSize:phone?15:"clamp(17px,1.44vw,23px)",lineHeight:phone?1.45:1.54,color:dark?"#CFDCE4":"#3C5869",transition:ease,margin:phone?"10px auto 14px":"22px 0 28px",maxWidth:phone?475:"89%"}}>{description}</motion.p>
<motion.div {...enter(.3)} style={{display:"flex",justifyContent:phone?"center":"flex-start",alignItems:"center",gap:phone?8:14,flexWrap:"wrap"}}>
{[[trial,config?.trial_label??"7 күн тегін оқу"],["#courses",config?.courses_label??"Курстарды көру"]].map(([url,label],i)=><motion.a key={label} href={url} onClick={i?jump:undefined} whileTap={still?undefined:{scale:.965}} whileHover={still?undefined:{y:-3,boxShadow:i?"0 8px 18px #00446616":"0 9px 23px #d9a60040"}} style={{...cta,boxSizing:"border-box",fontSize:phone?15:16,padding:phone?"0 10px":"0 24px",width:phone?"100%":"auto",maxWidth:phone?420:undefined,border:i?line:"none",background:i?"transparent":accent,color:i?blue:"#062F43",height:phone?47:56}}>{label}</motion.a>)}
</motion.div>
<HeroStatistics items={stats?.filter(s=>s.published)} />
</div>
{!phone&&gallery}
</section>}
<div aria-hidden="true" style={{borderTop:dark?"1px solid #ffffff30":"1px solid #bad4df"}}/>
<dialog ref={dialog} aria-labelledby="lessonTitle" onClick={e=>{if(e.target===dialog.current)dialog.current?.close()}} style={{position:"fixed",inset:0,margin:"auto",border:0,borderRadius:22,padding:0,width:"min(530px,92vw)",maxHeight:"88svh",color:ink,background:dark?"#082336":"white",boxShadow:"0 0 0 150vmax #001322a8"}}>
<div style={{padding:phone?22:34}}>
<div style={row}><b style={{fontSize:15,color:blue}}>{lesson.subject} · Үлгі сабақ</b><button onClick={()=>dialog.current?.close()} aria-label="Жабу" style={{...base,fontSize:26,width:44,height:44}}>×</button></div>
<h3 id="lessonTitle" style={{margin:"14px 0",fontSize:phone?24:27,lineHeight:1.15,letterSpacing:"-.035em"}}>{lesson.topic}</h3>
<p style={{lineHeight:1.55,fontSize:16,margin:"16px 0"}}>{lesson.intro}</p>
<div style={{padding:17,borderRadius:12,background:dark?"#ffffff12":"#e9f6fa",textAlign:"center",fontSize:23,fontWeight:650}}>{lesson.formula}</div>
<p style={{lineHeight:1.55,fontSize:16,margin:"16px 0"}}>{lesson.example}</p><strong style={{fontSize:19}}>{lesson.answer}</strong>
<p style={{fontSize:13,marginTop:18}}>Бұл — демонстрациялық сабақ. Нақты сабақтар жеке кабинетте қолжетімді.</p>
<a href="/courses" style={{...cta,display:"flex",marginTop:26}}>Курстар каталогы</a>
</div></dialog>
</div></div>}
