'use client'

import { useEffect, useRef, useState } from 'react'
import type { Map as LibreMap, Marker, StyleSpecification } from 'maplibre-gl'
import { LocateFixed, Minus, Plus } from 'lucide-react'
import type { Branch } from '@/lib/branches'
import 'maplibre-gl/dist/maplibre-gl.css'
import styles from './fenomen-branch.module.css'

const styleUrl='https://tiles.openfreemap.org/styles/liberty'
async function mapStyle(dark:boolean):Promise<StyleSpecification|string>{
  if(!dark)return styleUrl
  const response=await fetch(styleUrl)
  if(!response.ok)throw Error('Map style unavailable')
  const style:StyleSpecification=await response.json()
  for(const layer of style.layers){
    if(layer.type==='background')layer.paint={...layer.paint,'background-color':'#142531'}
    if(layer.type==='fill'){
      const color=layer.id.includes('water')?'#163b51':layer.id.includes('park')||layer.id.includes('wood')||layer.id.includes('grass')?'#214437':layer.id.includes('building')?'#2b414b':'#1b303a'
      layer.paint={...layer.paint,'fill-color':color,'fill-outline-color':'#263d47'}
    }
    if(layer.type==='fill-extrusion')layer.paint={...layer.paint,'fill-extrusion-color':'#344a55'}
    if(layer.type==='line'){
      const major=/trunk|primary|motorway/.test(layer.id), casing=layer.id.includes('casing')
      layer.paint={...layer.paint,'line-color':major?(casing?'#604623':'#b98b42'):layer.id.includes('water')?'#28576c':casing?'#182833':'#52646d'}
    }
    if(layer.type==='symbol'&&layer.layout?.['text-field'])layer.paint={...layer.paint,'text-color':'#c5d4dd','text-halo-color':'#12232e','text-halo-width':1.2}
  }
  return style
}
const motion=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:800

type Props={branches:Branch[];selected:Branch;dark:boolean;onSelect?:(id:string)=>void;onPoint?:(latitude:number,longitude:number)=>void}

export default function BranchMap({branches,selected,dark,onSelect,onPoint}:Props){
  const container=useRef<HTMLDivElement>(null)
  const map=useRef<LibreMap|null>(null)
  const markers=useRef<Marker[]>([])
  const latest=useRef({branches,selected,dark,onSelect,onPoint})
  latest.current={branches,selected,dark,onSelect,onPoint}
  const styleTheme=useRef(dark)
  const branchLocations=branches.map(b=>`${b.id}:${b.longitude}:${b.latitude}:${b.city}:${b.address}`).join("|")
  const [ready,setReady]=useState(false)
  const [failed,setFailed]=useState(false)
  const [attempt,setAttempt]=useState(0)
  const editor=!!onPoint
  function center(duration=motion(),zoom=16.6){
    const current=map.current,branch=latest.current.selected
    if(!current||!Number.isFinite(branch.latitude)||!Number.isFinite(branch.longitude))return
    const width=current.getContainer().clientWidth
    current.stop()
    current.easeTo({center:[branch.longitude,branch.latitude],zoom,offset:[!latest.current.onPoint&&width>670?width*.15:0,0],duration})
  }
  useEffect(()=>{
    const element=container.current
    if(!element)return
    let disposed=false, observer:IntersectionObserver|undefined, timeout:ReturnType<typeof setTimeout>|undefined, resize:ResizeObserver|undefined
    const init=async()=>{
      observer?.disconnect()
      try{
        const lib=(await import('maplibre-gl')).default
        if(disposed)return
        const initial=latest.current.selected
        const initialStyle=await mapStyle(latest.current.dark)
        if(disposed)return
        const instance=new lib.Map({container:element,style:initialStyle,center:[initial.longitude,initial.latitude],zoom:15.4,cooperativeGestures:!editor,scrollZoom:false,dragRotate:false,pitchWithRotate:false,attributionControl:false,keyboard:true,maxPitch:0})
        map.current=instance
        styleTheme.current=latest.current.dark
        instance.addControl(new lib.AttributionControl({compact:false}),'bottom-right')
        timeout=setTimeout(()=>{if(!disposed&&!instance.loaded())setFailed(true)},15000)
        instance.on('load',()=>{if(disposed)return;clearTimeout(timeout);setFailed(false);setReady(true);center()})
        instance.on('error',()=>{if(!instance.isStyleLoaded())setFailed(true)})
        instance.on('idle',()=>{if(!disposed&&instance.isStyleLoaded())setFailed(false)})
        instance.on('click',event=>latest.current.onPoint?.(Number(event.lngLat.lat.toFixed(6)),Number(event.lngLat.lng.toFixed(6))))
        resize=new ResizeObserver(()=>{instance.resize();if(instance.isStyleLoaded()){instance.stop();center(0,instance.getZoom())}});resize.observe(element)
      }catch{if(!disposed)setFailed(true)}
    }
    observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))void init()},{rootMargin:'240px'})
    observer.observe(element)
    return()=>{disposed=true;observer?.disconnect();resize?.disconnect();clearTimeout(timeout);markers.current.forEach(marker=>marker.remove());markers.current=[];map.current?.remove();map.current=null}
  // Map instance is scoped to its mounted container and retry attempt.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[attempt,editor])
  useEffect(()=>{
    if(!ready||!map.current||styleTheme.current===dark)return
    let active=true
    void mapStyle(dark).then(style=>{if(active&&map.current){styleTheme.current=dark;map.current.setStyle(style)}}).catch(()=>{if(active)setFailed(true)})
    return()=>{active=false}
  },[dark,ready])
  useEffect(()=>{
    if(!ready||!map.current)return
    let disposed=false
    void import('maplibre-gl').then(({default:lib})=>{
      const instance=map.current
      if(disposed||!instance)return
      markers.current.forEach(marker=>marker.remove())
      markers.current=branches.filter(branch=>Number.isFinite(branch.latitude)&&Number.isFinite(branch.longitude)).map(branch=>{
        const button=document.createElement('button')
        button.type='button';button.className=styles.marker;button.dataset.selected=String(branch.id===selected.id);button.setAttribute('aria-label',`${branch.city}, ${branch.address}`)
        const pin=document.createElement('span');pin.className=styles.pin
        const logo=document.createElement('img');logo.src='/fenomen-hero/fenomen.jpg';logo.alt='';pin.append(logo)
        const label=document.createElement('span');label.className=styles.markerLabel;label.textContent='FENOMEN';button.append(pin,label)
        button.addEventListener('click',event=>{event.stopPropagation();latest.current.onSelect?.(branch.id)})
        return new lib.Marker({element:button,anchor:'center'}).setLngLat([branch.longitude,branch.latitude]).addTo(instance)
      })
      center()
    })
    return()=>{disposed=true}
  // Reposition and refresh markers only when the selected branch or its coordinates change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[ready,branchLocations,selected.id,selected.latitude,selected.longitude])
  return <div className={styles.mapPanel} data-theme={dark?'dark':'light'}><div ref={container} className={styles.map} aria-label={`${selected.city}, ${selected.address}`} />
    {!ready&&!failed&&<div className={styles.mapMessage}>Карта жүктелуде…</div>}
    {failed&&<div className={styles.mapMessage}><span>Карта жүктелмеді.</span><button type="button" onClick={()=>{setReady(false);setFailed(false);setAttempt(value=>value+1)}}>Қайталау</button></div>}
    <div className={styles.mapControls}><button aria-label="Жақындату" type="button" disabled={!ready} onClick={()=>map.current?.zoomIn({duration:motion()})}><Plus/></button><button aria-label="Алыстату" type="button" disabled={!ready} onClick={()=>map.current?.zoomOut({duration:motion()})}><Minus/></button><button aria-label="Филиалды көрсету" type="button" disabled={!ready} onClick={()=>center()}><LocateFixed/></button></div>
  </div>
}
