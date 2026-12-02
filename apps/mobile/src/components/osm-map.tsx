import { colors, type LatLng } from "@waka/core";
import { useEffect, useMemo, useRef } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { WebView } from "react-native-webview";

// react-native-webview's class typings don't line up with React 19 JSX types yet.
const WV = WebView as unknown as React.ComponentType<any>;
import type { MapPin } from "@/components/app-map";

/** Key-free live map (Leaflet + CARTO/OpenStreetMap tiles) for builds without a Google Maps key. */
export function OsmMap({ pins, route, style, center, fitKey }: { pins: MapPin[]; route?: LatLng[]; style?: StyleProp<ViewStyle>; center?: LatLng; fitKey?: string }) {
  const ref = useRef<any>(null);
  const c = center ?? pins[0] ?? { lat: 6.4281, lng: 3.4216 };
  const html = useMemo(() => HTML(c.lat, c.lng), []); // eslint-disable-line react-hooks/exhaustive-deps
  const key = fitKey ?? `${pins.map((p) => p.kind).join()}-${route?.length ?? 0}`;
  const payload = JSON.stringify({ pins, route: route ?? [], fit: key });
  useEffect(() => { ref.current?.injectJavaScript(`window.wakaUpdate && window.wakaUpdate(${payload}); true;`); }, [payload]);
  return (
    <WV ref={ref} style={[StyleSheet.absoluteFill, style]} originWhitelist={["*"]} source={{ html }} scrollEnabled={false}
      onLoadEnd={() => ref.current?.injectJavaScript(`window.wakaUpdate && window.wakaUpdate(${payload}); true;`)}
      setSupportMultipleWindows={false} javaScriptEnabled domStorageEnabled />
  );
}

const HTML = (lat: number, lng: number) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#m{margin:0;height:100%;background:#EEF2F0}.leaflet-control-attribution{font-size:9px}
.p{border-radius:50%;border:2.5px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.car{width:26px;height:26px;border-radius:13px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.stop{width:18px;height:18px;border-radius:5px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3)}</style>
</head><body><div id="m"></div><script>
var map=L.map('m',{zoomControl:false,attributionControl:true}).setView([${lat},${lng}],14);
L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',{maxZoom:19,subdomains:'abcd',attribution:'© OpenStreetMap © CARTO'}).addTo(map);
var layer=L.layerGroup().addTo(map),lastFit=null;
function icon(k,h){
  if(k==='car'||k==='driver'){var bg=k==='car'?'${colors.dark}':'${colors.primary}',fg=k==='car'?'${colors.primary}':'${colors.dark}';
    return L.divIcon({className:'',iconSize:[26,26],html:'<div class="car" style="background:'+bg+';transform:rotate('+(h||0)+'deg)"><svg width="13" height="13" viewBox="0 0 24 24"><path fill="'+fg+'" d="M12 2 4 21l8-4 8 4z"/></svg></div>'});}
  if(k==='me')return L.divIcon({className:'',iconSize:[18,18],html:'<div class="p" style="width:14px;height:14px;background:${colors.primary}"></div>'});
  return L.divIcon({className:'',iconSize:[18,18],html:'<div class="stop" style="background:'+(k==='pickup'?'${colors.primary}':'${colors.dark}')+'"></div>'});
}
window.wakaUpdate=function(d){
  layer.clearLayers();var pts=[];
  if(d.route&&d.route.length>1){var ll=d.route.map(function(p){return[p.lat,p.lng]});
    L.polyline(ll,{color:'${colors.dark}',weight:7}).addTo(layer);L.polyline(ll,{color:'${colors.primary}',weight:4}).addTo(layer);pts=pts.concat(ll);}
  d.pins.forEach(function(p){L.marker([p.lat,p.lng],{icon:icon(p.kind,p.heading),title:p.title||''}).addTo(layer);pts.push([p.lat,p.lng]);});
  if(d.fit!==lastFit){lastFit=d.fit;
    if(pts.length>1)map.fitBounds(pts,{paddingTopLeft:[40,80],paddingBottomRight:[40,300]});else if(pts.length===1)map.setView(pts[0],15);}
};
</script></body></html>`;
