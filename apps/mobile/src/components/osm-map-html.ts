// The Leaflet map page shown inside the WebView (kept free of React Native imports so it can be tested in a browser).
import { LEAFLET_CSS, LEAFLET_JS } from "./leaflet-bundle";

export function buildMapHtml({ lat, lng, tileUrl, dark, primary }: { lat: number; lng: number; tileUrl: string; dark: string; primary: string }) {
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>${LEAFLET_CSS}</style>
<script>${LEAFLET_JS.replace(/<\/script>/gi, "<\\/script>")}</script>
<style>html,body,#m{margin:0;height:100%;background:#EEF2F0}.leaflet-control-attribution{font-size:9px}
.p{border-radius:50%;border:2.5px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.car{width:26px;height:26px;border-radius:13px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.stop{width:18px;height:18px;border-radius:5px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3)}</style>
</head><body><div id="m"></div><script>
var map=L.map('m',{zoomControl:false,attributionControl:true}).setView([${lat},${lng}],14);
L.tileLayer('${tileUrl}',{maxZoom:19,attribution:'© OpenStreetMap contributors · Geoapify'}).addTo(map);
var layer=L.layerGroup().addTo(map),lastFit=null,lastCenter=null;
function icon(k,h){
  if(k==='car'||k==='driver'){var bg=k==='car'?'${dark}':'${primary}',fg=k==='car'?'${primary}':'${dark}';
    return L.divIcon({className:'',iconSize:[26,26],html:'<div class="car" style="background:'+bg+';transform:rotate('+(h||0)+'deg)"><svg width="13" height="13" viewBox="0 0 24 24"><path fill="'+fg+'" d="M12 2 4 21l8-4 8 4z"/></svg></div>'});}
  if(k==='me')return L.divIcon({className:'',iconSize:[18,18],html:'<div class="p" style="width:14px;height:14px;background:${primary}"></div>'});
  return L.divIcon({className:'',iconSize:[18,18],html:'<div class="stop" style="background:'+(k==='pickup'?'${primary}':'${dark}')+'"></div>'});
}
window.wakaUpdate=function(d){
  layer.clearLayers();var pts=[];
  if(d.route&&d.route.length>1){var ll=d.route.map(function(p){return[p.lat,p.lng]});
    L.polyline(ll,{color:'${dark}',weight:7}).addTo(layer);L.polyline(ll,{color:'${primary}',weight:4}).addTo(layer);pts=pts.concat(ll);}
  d.pins.forEach(function(p){L.marker([p.lat,p.lng],{icon:icon(p.kind,p.heading),title:p.title||''}).addTo(layer);pts.push([p.lat,p.lng]);});
  var fitAll=function(){if(pts.length>1)map.fitBounds(pts,{paddingTopLeft:[40,80],paddingBottomRight:[40,300],maxZoom:16});else if(pts.length===1)map.setView(pts[0],15);};
  if(!pts.length&&d.center){var c=d.center.lat.toFixed(4)+','+d.center.lng.toFixed(4);if(c!==lastCenter){lastCenter=c;map.setView([d.center.lat,d.center.lng],15);}}
  else if(d.fit!==lastFit){lastFit=d.fit;fitAll();}
  else{var b=map.getBounds().pad(-0.1),out=pts.some(function(p){return !b.contains(p)});if(out)fitAll();} // follow pins that move off-screen (the car, a new GPS fix)
};
</script></body></html>`;
}
