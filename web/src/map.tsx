import {useEffect,useRef} from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type {MonitoringWorker,Site} from './model'
const colors={green:'#428065',yellow:'#c28926',red:'#b54749',inactive:'#65736e'}
function label(text:string){const node=document.createElement('span');node.textContent=text;return node}
export default function ActivityMap({workers,sites}:{workers:MonitoringWorker[];sites:Site[]}){
 const root=useRef<HTMLDivElement>(null), map=useRef<L.Map|null>(null), layer=useRef<L.LayerGroup|null>(null), fitted=useRef(false)
 useEffect(()=>{if(!root.current)return;const m=L.map(root.current,{scrollWheelZoom:false}).setView([-6.16,106.94],12);map.current=m;layer.current=L.layerGroup().addTo(m)
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'}).addTo(m)
 const resize=new ResizeObserver(()=>m.invalidateSize());resize.observe(root.current)
 return()=>{resize.disconnect();m.remove();map.current=null;layer.current=null;fitted.current=false}},[])
 useEffect(()=>{const m=map.current,l=layer.current;if(!m||!l)return;l.clearLayers();const bounds=L.latLngBounds([])
 for(const s of sites){const pos=L.latLng(s.latitude,s.longitude);if(s.kind!=='office')bounds.extend(pos);L.circle(pos,{radius:s.radius,color:s.kind==='restricted'?'#bf4b49':'#47886e',weight:2,fillOpacity:.09}).bindTooltip(label(s.name)).addTo(l)}
 for(const worker of workers){const points=[...(worker.points||[])].sort((a,b)=>a.timestamp-b.timestamp);const coords=points.map(p=>L.latLng(p.latitude,p.longitude));if(!coords.length)continue
 const color=colors[worker.status]||colors.inactive;L.polyline(coords,{color,weight:3,opacity:.6}).addTo(l);const last=coords[coords.length-1];bounds.extend(last);L.circleMarker(last,{radius:7,color:'#fff',weight:2,fillColor:color,fillOpacity:1}).bindTooltip(label(worker.name+' · '+worker.phase)).addTo(l)}
 if(!fitted.current&&bounds.isValid()){m.fitBounds(bounds.pad(.12),{maxZoom:15});fitted.current=true}
 },[workers,sites])
 return <div role="region" aria-label="Peta lokasi dan riwayat GPS" className="activity-map" ref={root}/>
}
