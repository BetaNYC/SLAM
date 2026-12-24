import{A as e,G as t,J as n,O as r,V as i,it as a,j as o,p as s,t as c,x as l}from"./BV9f398b.js";var u=e(`<p><strong>Distances are approximate.</strong> The law measures from the center of the nearest entrance
	of one building to the center of the nearest entrance of the other. SLAM cannot measure door to door:
	it has no entrance locations. It measures a straight line between approximate building points, from
	the City's address search or from each dataset's own map point.<!></p>`);function d(e,d){let f=c(d,`compact`,3,!1);var p=u();let m;var h=n(t(p),2),g=e=>{var t=o();t.nodeValue=` Those points can sit
	away from the door, so a SLAM distance can differ from an entrance-to-entrance measurement by tens
	of feet or more, especially for large or corner buildings. Treat a distance near a limit as close,
	not as over or under it.`,r(e,t)};l(h,e=>{f()||e(g)}),a(p),i(()=>m=s(p,1,`distance-note svelte-1kfme54`,null,m,{compact:f()})),r(e,p)}export{d as t};