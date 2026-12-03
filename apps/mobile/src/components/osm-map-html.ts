// The Leaflet map page shown inside the WebView on Android (and an iframe on web).
// Kept free of React Native imports so it can be tested in a plain browser.
//
// window.wakaUpdate({ pins, route, trail, fit, center, follow, bottomInset }) is called on every change:
//  - pins are persistent markers keyed by id; moving pins (the car) glide to their new position and
//    turn to face the direction of travel instead of jumping.
//  - follow: a pin id to keep centred at street level (e.g. the car during a trip). Dragging the map
//    pauses following and shows a "Re-centre" button; the app can also send follow:null for an overview.
//  - trail: where the car has already been (drawn faded), route: the road still ahead.
import { LEAFLET_CSS, LEAFLET_JS } from "./leaflet-bundle";

export function buildMapHtml({ lat, lng, tileUrl, dark, primary }: { lat: number; lng: number; tileUrl: string; dark: string; primary: string }) {
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>${LEAFLET_CSS}</style>
<script>${LEAFLET_JS.replace(/<\/script>/gi, "<\\/script>")}</script>
<style>html,body,#m{margin:0;height:100%;background:#EEF2F0}.leaflet-control-attribution{font-size:9px}
.p{border-radius:50%;border:2.5px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.halo{position:absolute;left:-9px;top:-9px;width:36px;height:36px;border-radius:50%;background:rgba(6,207,156,.22);animation:pulse 2s infinite}
@keyframes pulse{0%{transform:scale(.6);opacity:1}100%{transform:scale(1.6);opacity:0}}
.car{width:34px;height:34px;display:flex;align-items:center;justify-content:center;transition:transform .9s linear}
.car svg{filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
.stop{width:20px;height:20px;border-radius:6px;border:3px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.35)}
.tag{background:#fff;border-radius:10px;padding:3px 8px;font:700 11px -apple-system,Roboto,sans-serif;color:${dark};box-shadow:0 1px 4px rgba(0,0,0,.25);white-space:nowrap}
#rc{position:absolute;right:12px;z-index:999;display:none;background:#fff;border:0;border-radius:20px;padding:9px 14px;font:700 13px -apple-system,Roboto,sans-serif;color:${dark};box-shadow:0 2px 8px rgba(0,0,0,.25)}</style>
</head><body><div id="m"></div><button id="rc">◎ Re-centre</button><script>
var map=L.map('m',{zoomControl:false,attributionControl:true}).setView([${lat},${lng}],15);
L.tileLayer('${tileUrl}',{maxZoom:19,attribution:'© OpenStreetMap contributors · Geoapify'}).addTo(map);
var markers={},routeLine=null,routeCasing=null,trailLine=null,lastFit=null,lastCenter=null,state={follow:null,bottom:300,userMoved:false,pts:[]};
var rc=document.getElementById('rc');
function setRc(){rc.style.bottom=(state.bottom+12)+'px';rc.style.display=state.userMoved?'block':'none';}
map.on('dragstart',function(){state.userMoved=true;setRc();});
rc.onclick=function(){state.userMoved=false;setRc();view(true);};

function carSvg(bg,fg){return '<svg width="30" height="30" viewBox="0 0 30 30"><circle cx="15" cy="15" r="13" fill="'+bg+'" stroke="#fff" stroke-width="2.5"/><path d="M15 6.5 9 22l6-3.4L21 22z" fill="'+fg+'"/></svg>';}
function iconFor(p){
  var k=p.kind;
  if(k==='car')return L.divIcon({className:'',iconSize:[34,34],iconAnchor:[17,17],html:'<div class="car">'+carSvg('${dark}','${primary}')+'</div>'});
  if(k==='driver')return L.divIcon({className:'',iconSize:[34,34],iconAnchor:[17,17],html:'<div class="car">'+carSvg('${primary}','${dark}')+'</div>'});
  if(k==='me')return L.divIcon({className:'',iconSize:[18,18],iconAnchor:[9,9],html:'<div style="position:relative"><div class="halo"></div><div class="p" style="width:14px;height:14px;background:${primary};position:relative"></div></div>'});
  var c=k==='pickup'?'${primary}':'${dark}';
  return L.divIcon({className:'',iconSize:[20,20],iconAnchor:[10,10],html:'<div style="position:relative"><div class="stop" style="background:'+c+'"></div>'+(p.title?'<div class="tag" style="position:absolute;left:24px;top:-1px">'+p.title.replace(/[<>&]/g,'')+'</div>':'')+'</div>'});
}
function bearing(a,b){var t=Math.PI/180,y=Math.sin((b[1]-a[1])*t)*Math.cos(b[0]*t),x=Math.cos(a[0]*t)*Math.sin(b[0]*t)-Math.sin(a[0]*t)*Math.cos(b[0]*t)*Math.cos((b[1]-a[1])*t);return (Math.atan2(y,x)/t+360)%360;}
function rotate(m,deg){var el=m.getElement&&m.getElement();var c=el&&el.querySelector('.car');if(c)c.style.transform='rotate('+Math.round(deg)+'deg)';}
// Glide a marker from where it is to where it now is, over ~1.6s, facing the way it moves.
function glide(m,to,heading){
  var from=m.getLatLng(),dist=map.distance(from,to);
  if(heading==null&&dist>3)heading=bearing([from.lat,from.lng],to);
  if(heading!=null){m._h=heading;rotate(m,heading);}
  if(dist<1||dist>3000){m.setLatLng(to);return;} // tiny jitter or teleport: no animation
  var start=performance.now(),dur=1600;cancelAnimationFrame(m._raf);
  (function step(now){var k=Math.min(1,(now-start)/dur);m.setLatLng([from.lat+(to[0]-from.lat)*k,from.lng+(to[1]-from.lng)*k]);
    if(state.follow===m._id&&!state.userMoved)map.panTo(m.getLatLng(),{animate:false});
    if(k<1)m._raf=requestAnimationFrame(step);})(start);
}
function view(force){
  var pts=state.pts,f=state.follow&&markers[state.follow];
  if(f){ if(force||!state.userMoved)map.setView(f.getLatLng(),Math.max(map.getZoom(),16),{animate:true}); return; }
  if(pts.length>1)map.fitBounds(pts,{paddingTopLeft:[40,70],paddingBottomRight:[40,state.bottom+20],maxZoom:17});
  else if(pts.length===1)map.setView(pts[0],16);
}
function line(cur,ll,opts){if(ll.length<2){if(cur)map.removeLayer(cur);return null;}if(cur){cur.setLatLngs(ll);return cur;}return L.polyline(ll,opts).addTo(map);}

window.wakaUpdate=function(d){
  state.bottom=d.bottomInset!=null?d.bottomInset:state.bottom;setRc();
  var route=(d.route||[]).map(function(p){return[p.lat,p.lng]}),trail=(d.trail||[]).map(function(p){return[p.lat,p.lng]});
  trailLine=line(trailLine,trail,{color:'#8A94A6',weight:5,opacity:.55,dashArray:'1 9',lineCap:'round'});
  routeCasing=line(routeCasing,route,{color:'${dark}',weight:8,opacity:.9});
  routeLine=line(routeLine,route,{color:'${primary}',weight:5});
  var seen={},pts=route.slice(),anchor=(d.pins||[]).filter(function(p){return p.kind!=='driver'})[0];
  (d.pins||[]).forEach(function(p){
    // Nearby cars are worth fitting into view; a driver across town shouldn't zoom the map out to the whole city.
    var fit=p.kind!=='driver'||!anchor||map.distance([anchor.lat,anchor.lng],[p.lat,p.lng])<3000;
    seen[p.id]=1;if(fit)pts.push([p.lat,p.lng]);var m=markers[p.id];
    if(!m||m._kind!==p.kind||m._title!==p.title){if(m)map.removeLayer(m);m=L.marker([p.lat,p.lng],{icon:iconFor(p),zIndexOffset:p.kind==='car'?1000:0}).addTo(map);m._id=p.id;m._kind=p.kind;m._title=p.title;markers[p.id]=m;if(p.heading!=null){m._h=p.heading;setTimeout(function(){rotate(m,p.heading)},0);}}
    else glide(m,[p.lat,p.lng],p.heading);
  });
  Object.keys(markers).forEach(function(id){if(!seen[id]){map.removeLayer(markers[id]);delete markers[id];}});
  state.pts=pts;
  var followChanged=(d.follow||null)!==state.follow;state.follow=d.follow||null;
  if(!pts.length&&d.center){var c=d.center.lat.toFixed(4)+','+d.center.lng.toFixed(4);if(c!==lastCenter){lastCenter=c;map.setView([d.center.lat,d.center.lng],16);}return;}
  if(d.fit!==lastFit||followChanged){lastFit=d.fit;state.userMoved=false;setRc();view(true);return;}
  if(!state.follow&&!state.userMoved){var b=map.getBounds().pad(-0.08);if(pts.some(function(p){return !b.contains(p)}))view(false);}
};
</script></body></html>`;
}
