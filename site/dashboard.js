(async()=>{
const manifest={"metrics":"data/metrics.json","history":"data/history.json","datasets":"data/datasets.json","scale":"data/scale.json","reef":"data/reef.json","segmentation":"data/segmentation.json","assets":"data/assets.json","figures":"data/figures.json","focus":"data/focus.json","overnight_figures":"data/overnight_figures.json","metric_names":"data/metric_names.json","validations":"data/validations.json","architectures":"data/architectures.json","literature":"data/literature.json"};
const D=Object.fromEntries(await Promise.all(Object.entries(manifest).map(async([k,p])=>[k,await (await fetch(p)).json()])));


const main = document.querySelector("main"), nav = document.querySelector("nav"), dialog = document.querySelector("dialog");
const detail = document.querySelector("#detail");
const pages = ["Overview","ScaleDINO quantitative results","ScaleDINO qualitative explorer",
  "CoralDiscovery quantitative results","CoralDiscovery qualitative explorer","Ablations","Datasets and annotations","Experiment history","Architecture campaign"];
const esc = v => String(v ?? "—").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pct = v => Number.isFinite(v) ? (100*v).toFixed(2)+"%" : "—";
const num = (v,d=3) => Number.isFinite(v) ? v.toFixed(d) : "—";
const html = (node,value) => { node.innerHTML=value; };
const asset = path => D.assets[path] || "";
let reefCases=[];
function initializeCases(){
  reefCases=D.reef.flatMap((r,runIndex)=>Object.entries(r.protocols).flatMap(([protocol,p])=>
    p.examples.map(e=>({...e,run:r.run,backbone:r.backbone,k:r.k,runIndex,protocol}))));
}
const classes = {old:"Known",shared_novel:"Shared novel",unseen:"Fully unseen"};
const options = val => [...new Set(val.filter(v=>v!==undefined&&v!==null&&v!==""))].sort((a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true}));
function filterControl(name, vals, chosen="") {
  return `<label>${esc(name)}<select data-key="${esc(name)}"><option value="">All</option>${options(vals).map(v=>
    `<option value="${esc(v)}"${String(v)===String(chosen)?" selected":""}>${esc(v)}</option>`).join("")}</select></label>`;
}
function save(name,data,type="application/json") {
  const url=typeof data==="string"&&data.startsWith("data:")?data:URL.createObjectURL((data instanceof Blob?data:new Blob([data],{type})));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();
  if(url.startsWith("blob:"))setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function downloadJSON(name,data){save(name+".json",JSON.stringify(data,null,2));}
function csv(rows) {
  return rows.map(row=>row.map(cell=>'"'+String(cell ?? "").replaceAll('"','""')+'"').join(",")).join("\n");
}
function table(container, columns, rows, {max=400}={}) {
  let state={column:-1,desc:false};
  function render() {
    const {column,desc}=state;
    const sorted=column<0?rows:[...rows].sort((a,b)=>{
      const x=columns[column][1](a), y=columns[column][1](b);
      if(x==null)return y==null?0:1;
      if(y==null)return -1;
      return (desc?-1:1)*(typeof x==="number"&&typeof y==="number"?x-y:String(x).localeCompare(String(y),undefined,{numeric:true}));
    });
    html(container,`<div class="tablewrap"><table><thead><tr>${columns.map(([label],i)=>`<th scope="col" ${column===i?`aria-sort="${desc?"descending":"ascending"}"`:""}><button data-sort="${i}">${esc(label)}${column===i?(desc?" ↓":" ↑"):""}</button></th>`).join("")}</tr></thead><tbody>${
      sorted.slice(0,max).map(row=>`<tr>${columns.map(([,get,fmt])=>`<td class="${typeof get(row)==="number"?"number":""}">${fmt?fmt(get(row),row):esc(get(row))}</td>`).join("")}</tr>`).join("")
    }</tbody></table></div>${rows.length>max?`<p class="muted fine">Showing ${max} of ${rows.length} rows. Export CSV for all filtered rows.</p>`:""}`);
    container.querySelectorAll("[data-sort]").forEach(btn=>btn.onclick=()=>{
      let i=Number(btn.dataset.sort);state={column:i,desc:state.column===i?!state.desc:false};render();
    });
  }
  render();
}
function quantitative(project,abla=false){
  const pool = D.metrics.filter(r=>(!project||r.project===project)&&(!abla||/geometric|correspondence|reseed|taxonomy|ablat|collapse/i.test(r.method+" "+r.run)));
  html(main,`<h1>${esc(abla?"Ablations":project+" quantitative results")}</h1>
   <p class="muted">One row per reported metric and protocol. Δ is in percentage points against the frozen baseline from the same run and evaluation. Seed summaries use matching settings and cohorts.</p>
   <div class="filters" id="filters">${["dataset","backbone","method","seed","protocol","view","run"].map(k=>filterControl(k,pool.map(r=>r[k]))).join("")}
   ${filterControl("metric",pool.flatMap(r=>Object.keys(r.metrics)))}</div><p id="count" class="fine"></p><button id="qc">Export filtered CSV</button><button id="qj">Export filtered JSON</button><div id="qt"></div>
   <h2>Run details</h2><p class="muted">Time, memory, split size, per-genus accuracy, and prototype occupancy appear when the source artifact records them.</p><div id="facts"></div>`);
  const filters=main.querySelector("#filters");let selection={};
  const cols=[["Dataset",r=>r.dataset],["Backbone",r=>r.backbone],["Method",r=>r.method],["Protocol",r=>r.protocol],
    ["View",r=>r.view],["Threshold",r=>r.threshold],["Seed",r=>r.seed],["Metric",r=>D.metric_names[r.metric]||r.metric],
    ["Value",r=>r.value,(v,r)=>r.metric==="cosine"?num(v):pct(v)],["Δ pp",r=>r.deltaValue,v=>num(v,2)],
    ["Seeds · mean ± SD",r=>r.seedSummary,v=>v?`${v[0]} · ${pct(v[1])} ± ${pct(v[2])}`:"—"],["N",r=>r.n],["Run",r=>r.run]];
  function render(){
    const parent=pool.filter(r=>Object.entries(selection).every(([k,v])=>!v||k==="metric"||String(r[k])===v));
    const rows=parent.flatMap(r=>Object.entries(r.metrics).filter(([k])=>!selection.metric||selection.metric===k)
      .map(([metric,value])=>({...r,metric,value,deltaValue:r.delta[metric],seedSummary:r.summary[metric]})));
    main.querySelector("#count").textContent=rows.length+" metric rows";
    table(main.querySelector("#qt"),cols,rows);
    main.querySelector("#qc").onclick=()=>save("metrics.csv",csv([cols.map(c=>c[0]),...rows.map(r=>cols.map(c=>c[1](r)))]),"text/csv");
    main.querySelector("#qj").onclick=()=>downloadJSON("metrics",rows);
    const runs=[...new Map(parent.map(r=>[r.run+" "+r.method,{run:r.run,method:r.method,counts:r.counts,extra:r.extra}])).values()];
    html(main.querySelector("#facts"),runs.slice(0,30).map(r=>`<details><summary>${esc(r.run)} · ${esc(r.method)}</summary><pre>${esc(JSON.stringify({...r.counts,...r.extra},null,2))}</pre></details>`).join(""));
  }
  filters.onchange=e=>{selection[e.target.dataset.key]=e.target.value;render();};render();
}
function downloadButtons(node,example,svgGetter){
  node.querySelector("[data-json]").onclick=()=>downloadJSON(example.id,example);
  const csvButton=node.querySelector("[data-csv]");
  if(csvButton)csvButton.onclick=()=> {
    const matches=Object.entries(example.methods||{}).flatMap(([name,m])=>(m.query||[]).map((q,i)=>
      [name,...q,...m.target[i],m.errors[i],m.errors[i]<=example.threshold]));
    const lines=matches.length?[["method","query_x","query_y","prediction_x","prediction_y","error","correct"],...matches]:
      [["method","cluster","matched_genus","score","correct"],...Object.entries(example.methods||{}).map(([m,r])=>[m,r.cluster,r.matched,r.score,r.correct])];
    save(example.id+".csv",csv(lines),"text/csv");
  };
  if(!svgGetter)return;
  node.querySelector("[data-svg]").onclick=()=>save(example.id+".svg",svgGetter(),"image/svg+xml");
  for(const [format,fn] of [["png",png300],["pdf",pdfFigure]]){
    node.querySelector("[data-"+format+"]").onclick=async()=>{
      try{await fn(svgGetter(),example.id);}catch(error){node.querySelector(".export-status").textContent=error.message;}
    };
  }
}
function crc32(bytes){let crc=-1;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^(-1))>>>0;}
async function canvasFromSvg(svg){
  const image = new Image();
  image.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
  await image.decode();
  const c=document.createElement("canvas");c.width=2400;c.height=Math.round(2400*image.height/image.width);
  c.getContext("2d").drawImage(image,0,0,c.width,c.height);return c;
}
async function png300(svg,id){
  const c=await canvasFromSvg(svg), blob=await new Promise(r=>c.toBlob(r,"image/png"));
  const bytes=new Uint8Array(await blob.arrayBuffer()), meta=new Uint8Array(21), v=new DataView(meta.buffer);
  v.setUint32(0,9);meta.set([112,72,89,115],4);v.setUint32(8,11811);v.setUint32(12,11811);meta[16]=1;v.setUint32(17,crc32(meta.slice(4,17)));
  save(id+".png",new Blob([bytes.slice(0,33),meta,bytes.slice(33)],{type:"image/png"}));
}
async function pdfFigure(svg,id){
  const c=await canvasFromSvg(svg);
  const jpg=Uint8Array.from(atob(c.toDataURL("image/jpeg",.96).split(",")[1]),x=>x.charCodeAt(0));
  const encode=s=>new TextEncoder().encode(s);const blocks=[];let size=0;const offsets=[0];
  const push=b=>{const bytes=typeof b==="string"?encode(b):b;blocks.push(bytes);size+=bytes.length;};
  const obj=(n,body)=>{offsets[n]=size;push(n+" 0 obj\n");body();push("\nendobj\n");};
  const w=c.width*72/300,h=c.height*72/300;
  push("%PDF-1.4\n");
  obj(1,()=>push("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2,()=>push("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"));
  obj(3,()=>push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /F 4 0 R >> >> /Contents 5 0 R >>`));
  obj(4,()=>{push(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);push(jpg);push("\nendstream");});
  const contents=`q ${w} 0 0 ${h} 0 0 cm /F Do Q\n`;
  obj(5,()=>push(`<< /Length ${contents.length} >>\nstream\n${contents}endstream`));
  const start=size;
  push("xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+
      "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF");
  save(id+".pdf",new Blob(blocks,{type:"application/pdf"}));
}
function formatButtons(figure=true){return `<div class="fig-actions">${figure?'<button data-pdf>PDF</button><button data-svg>SVG</button><button data-png>PNG · 300 dpi</button>':""}<button data-csv>CSV</button><button data-json>JSON</button><span class="export-status"></span></div>`;}
function scaleSvg(e,name) {
  const r=e.methods[name]||{}, layout=[[15,48,230,285],[280,48,255,285],[600,48,255,285]];
  const panels=["source","query","reference"];
  const images=panels.map((label,i)=>{
    const [x,y,w,h]=layout[i];
    if (!e.panels[label]) return "";
    return `<text x="${x}" y="41">(${"abc"[i]}) ${esc(label)}${i? " · "+e.sizes[i-1].join("×")+" px":""}</text><image x="${x}" y="${y}" width="${w}" height="${h}" href="${asset(e.panels[label])}" preserveAspectRatio="xMidYMid meet"/>`;
  }).join("");
  function map(p,i) {
    const [x0,y0,x1,y1]=e.boxes[i], [x,y,w,h]=layout[i+1];
    const s=Math.min(w/e.sizes[i][0],h/e.sizes[i][1]);
    return [x+(w-e.sizes[i][0]*s)/2+(p[0]-x0)/(x1-x0)*e.sizes[i][0]*s,
            y+(h-e.sizes[i][1]*s)/2+(p[1]-y0)/(y1-y0)*e.sizes[i][1]*s];
  }
  const lines=(r.query||[]).map((p,i)=>{
    const [x,y]=map(p,0),[u,v]=map(r.target[i],1),[gx,gy]=map(p,1), color=r.errors[i]<=e.threshold?"#198653":"#c44336";
    return `<path d="M${x},${y} L${u},${v}" stroke="${color}" stroke-width="1.55" opacity=".82"/><circle cx="${u}" cy="${v}" r="2.8" fill="${color}"/><path d="M${gx-4},${gy}h8m-4,-4v8" stroke="#f8bf40" stroke-width="1.7"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="385" viewBox="0 0 880 385" font-family="Arial,sans-serif" font-size="12" fill="#17252e"><rect width="880" height="385" fill="white"/><text x="15" y="20" font-weight="bold">${esc(name)} · ${esc(e.protocol)}</text>${images}${lines}
  <text x="15" y="355">Green within tolerance · red outside tolerance · amber ground-truth location where available</text>
  <text x="15" y="374">${esc(e.identity)} · ${esc(e.truth_note)}</text></svg>`;
}
function segSvg(e){
  const labels=[["source","Source"],["truth","Semantic labels"],["prediction","SegFormer"],["errors","Error mask"]];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="555" font-family="Arial,sans-serif" font-size="14" fill="#17252e"><rect width="1000" height="555" fill="white"/>${labels.map(([key,label],i)=>{
    const x=(i%2)*500+8,y=Math.floor(i/2)*267+24;
    return `<text x="${x}" y="${y-7}">(${"abcd"[i]}) ${label}</text><image x="${x}" y="${y}" width="484" height="242" href="${asset(e.panels[key])}"/>`;
  }).join("")}<text x="8" y="548">Coralscapes V2 test · ${esc(e.id)} · valid-pixel accuracy ${pct(e.accuracy)} · Sauder et al.</text></svg>`;
}
function zoom(target,svg){
  html(target,`<div class="toolbar"><label>Panel zoom <input type="range" min="60" max="200" value="100" step="10"></label></div><div class="figure">${svg}</div>`);
  const element=target.querySelector("svg"), width=Number(element.getAttribute("width"));
  target.querySelector("input").oninput=e=>{const scale=Number(e.target.value)/100;element.style.width=width*scale+"px";element.style.height="auto";};
}
function heatmap(c, values, height,width, min,max){
  c.width=width;c.height=height;
  const ctx=c.getContext("2d"),im=ctx.createImageData(width,height);
  values.forEach((v,i)=>{
    const x=v===null?null:Math.min(1,Math.max(0,(v-min)/(max-min)));
    im.data.set(x===null?[232,238,240,255]:[35+205*x,108-65*x,156-100*x,255],i*4);
  });
  ctx.putImageData(im,0,0);
}
function inspectScale(e) {
  const names=Object.keys(e.methods);
  html(detail,`<h2>${esc(e.identity)}</h2><p>${esc(e.dataset)} · ${esc(e.protocol)} · ${esc(e.resolution)} · ${esc(e.selection)}</p>
    <p class="notice">${esc(e.truth_note)}</p><div class="filters">${filterControl("method",names)}</div><div id="scaleView"></div>
    ${formatButtons()}<div class="heat"><section><h3>Spatial error</h3><canvas id="err"></canvas></section><section><h3>Feature cosine similarity</h3><canvas id="sim"></canvas></section></div>
    <div id="scaleRead"></div><div id="gallery"></div><div id="mask"></div>`);
  const method=detail.querySelector("select");method.firstElementChild.remove();
  method.value=names.includes("dinov3-large geometric-s37")?"dinov3-large geometric-s37":names[0];
  const getter=()=>scaleSvg(e,method.value);
  const render=()=>{
    zoom(detail.querySelector("#scaleView"),getter());
    const m=e.methods[method.value];
    const err=detail.querySelector("#err"), sim=detail.querySelector("#sim");
    err.hidden=!m.heat;sim.hidden=!m.cosine;
    if(m.heat){const side=Math.round(Math.sqrt(m.heat.length));heatmap(err,m.heat,side,side,0,Math.max(e.threshold*2,.01));}
    if(m.cosine)heatmap(sim,m.cosine.flat(),m.cosine.length,m.cosine[0].length,-1,1);
    html(detail.querySelector("#scaleRead"),`<p>PCK ${pct(m.pck)} · ${esc(m.count??"—")} eligible points · mean error ${num(m.mean_error)} ${esc(e.unit)} · identity rank ${esc(m.rank??"—")}</p>`);
    html(detail.querySelector("#gallery"),m.gallery?`<h3>Top five · ${esc(m.gallery_unit||"cosine similarity")}</h3><div class="gallery">${m.gallery.map(([id,value],i)=>`<div class="${id===e.id?"good":""}">${asset(D.scale.gallery[id])?`<img alt="Gallery crown" src="${asset(D.scale.gallery[id])}">`:""}<b>${i+1}. ${num(value)}</b><br>${esc(id)}${id===e.id?" · correct identity":""}</div>`).join("")}</div>`:"");
  };
  if(e.masks)html(detail.querySelector("#mask"),`<h3>Original crown masks</h3><div class="panel-grid">${e.masks.map((path,i)=>`<figure><img alt="Crown mask" src="${asset(path)}"><figcaption>${i?"Reference":"Query"}</figcaption></figure>`).join("")}</div>`);
  method.onchange=render;render();downloadButtons(detail,e,getter);
}
function inspectSeg(e){
  html(detail,`<h2>${esc(e.id)} · Coralscapes V2</h2><p>Published semantic annotation and checkpoint inference. Valid-pixel accuracy ${pct(e.accuracy)}.</p>
    <div id="segView"></div>${formatButtons()}<h3>Ground-truth classes</h3><div id="segClasses"></div>`);
  zoom(detail.querySelector("#segView"),segSvg(e));
  table(detail.querySelector("#segClasses"),[["Class",r=>r.label],["Pixels",r=>r.pixels]],e.classes);
  downloadButtons(detail,e,()=>segSvg(e));
  detail.querySelector("[data-csv]").onclick=()=>save(e.id+".csv",csv([["id","label","pixels"],...e.classes.map(r=>[r.id,r.label,r.pixels])]),"text/csv");
}
function inspectReef(e){
  html(detail,`<h2>${esc(e.genus)} · ReefNet point ${esc(e.id)}</h2><p>${esc(e.taxonomy.join(" / "))} · ${esc(classes[e.category])} · survey ${esc(e.survey)} · ${esc(e.protocol)} · ${esc(e.selection)}</p>
    <p class="notice">Original and backbone crop pixels are withheld pending source-specific redistribution clearance. Coordinates show available annotations from the same image. Matched genus is the evaluation-time Hungarian assignment.</p>
    <p>Selected point (${e.point.join(", ")}) · crop ${e.crop_size} → ${e.input_size} pixels · ${esc(e.backbone)} · K=${esc(e.k)}</p>
    ${formatButtons(false)}<h3>Per-method assignments</h3><div id="rp"></div>
    <h3>Point locations</h3><div id="pointMap"></div><h3>Available point annotations</h3><div id="points"></div><h3>Nearest evaluation neighbors</h3><div id="rn"></div>`);
  table(detail.querySelector("#rp"),[["Method",r=>r.method],["Predicted cluster",r=>r.cluster],["Evaluation-matched genus",r=>r.matched],
    ["Score",r=>r.score,v=>num(v)],["Score type",r=>r.unit],["Correct",r=>r.correct?"Yes":"No",v=>`<b class="${v==="Yes"?"good":"bad"}">${v}</b>`]],
    Object.entries(e.methods).map(([method,r])=>({method,...r})));
  const points=e.release_points?.length?e.release_points:e.annotated_points;
  const x=points.map(p=>p[0]),y=points.map(p=>p[1]),mx=Math.max(...x,e.point[0]),my=Math.max(...y,e.point[1]);
  const px=v=>20+v/(mx||1)*540,py=v=>15+v/(my||1)*235;
  const [cx,cy]=e.point, half=e.crop_size/2;
  html(detail.querySelector("#pointMap"),`<svg width="580" height="280" role="img" aria-label="Published point coordinates and selected backbone crop">
    <rect x="20" y="15" width="540" height="235" fill="#f3f6f7" stroke="#adbec6"/>
    <rect x="${px(cx-half)}" y="${py(cy-half)}" width="${px(cx+half)-px(cx-half)}" height="${py(cy+half)-py(cy-half)}" fill="none" stroke="#c44336"/>
    ${points.map(([a,b,label])=>`<circle cx="${px(a)}" cy="${py(b)}" r="2.5" fill="#167488"><title>${esc(label)} · ${a}, ${b}</title></circle>`).join("")}
    <circle cx="${px(cx)}" cy="${py(cy)}" r="5" fill="#c44336"/><text x="20" y="271" font-size="12">Coordinate extent · red point and box mark the evaluated crop</text></svg>`);
  table(detail.querySelector("#points"),[["X",r=>r[0]],["Y",r=>r[1]],["Released label",r=>r[2]],["Selected",r=>r[0]===e.point[0]&&r[1]===e.point[1]?"●":""]],points);
  table(detail.querySelector("#rn"),[["Point",r=>r.id],["Genus",r=>r.genus],["Cosine similarity",r=>r.cosine,v=>num(v)]],e.neighbors);
  downloadButtons(detail,e);
}
async function showCase(e){
  if(e.detail_url){
    try{
      const response=await fetch(e.detail_url);
      if(!response.ok)throw new Error(response.status);
      e=await response.json();
    }catch(error){detail.textContent="Unable to load correspondence details: "+error.message;dialog.showModal();return;}
  }
  if(e.dataset==="ReefNet")inspectReef(e);
  else if(e.dataset==="Coralscapes V2")inspectSeg(e);
  else inspectScale(e);
  dialog.showModal();
}
function qualitative(scale){
  const rows=scale?D.scale.examples:[...reefCases,...D.segmentation];
  html(main,`<h1>${scale?"ScaleDINO":"CoralDiscovery"} qualitative explorer</h1>
    <p class="muted">${scale?"Compare identical query points across methods. Actual crop sizes and the ground-truth protocol appear in each inspection.":"Inspect actual Coralscapes imagery, and ReefNet point annotations and assignments. GCD and open-world mappings are computed separately."}</p>
    <div id="qf" class="filters"></div><p id="examples-count" class="fine"></p><div id="cases" class="grid"></div>${scale?"":'<div id="diagnostics"></div>'}`);
  const f=main.querySelector("#qf"), selected={};
  const vals={dataset:rows.map(r=>r.dataset),survey:rows.map(r=>r.survey),protocol:rows.map(r=>r.protocol),
    backbone:scale?rows.flatMap(r=>Object.keys(r.methods).filter(m=>m.startsWith("dino")).map(m=>m.split(" ")[0])):rows.map(r=>r.backbone),
    method:rows.flatMap(r=>Object.keys(r.methods||{})),seed:scale?rows.flatMap(r=>Object.keys(r.methods).map(m=>m.match(/-s(\d+)/)?.[1])):[],
    resolution:rows.map(r=>r.resolution),genus:rows.map(r=>r.genus),selection:rows.map(r=>r.selection),correctness:["Correct","Incorrect"]};
  html(f,Object.entries(vals).filter(([,v])=>options(v).length).map(([k,v])=>filterControl(k,v)).join(""));
  function render(){
    const filtered=rows.filter(r=>Object.entries(selected).every(([k,v])=>{
      if(!v)return true;
      if(k==="backbone"&&scale)return Object.keys(r.methods).some(m=>m.startsWith(v));
      if(k==="seed")return Object.keys(r.methods||{}).some(m=>m.endsWith("-s"+v));
      if(k==="method")return v in (r.methods||{});
      if(k==="correctness"){
        const methods=selected.method?[r.methods?.[selected.method]]:Object.values(r.methods||{});
        return methods.some(m=>m&&(m.correct!==undefined?m.correct===(v==="Correct"):m.rank? (m.rank===1)===(v==="Correct"):false));
      }
      return String(r[k])===v;
    }));
    main.querySelector("#examples-count").textContent=filtered.length+" case views";
    const host=main.querySelector("#cases");
    html(host,filtered.map((e,i)=>`<button class="case" data-i="${i}">${e.panels?.source?`<img loading="lazy" alt="" src="${asset(e.panels.source)}">`:""}
      <b>${esc(e.genus||e.id)}</b><span>${esc(e.dataset)} · ${esc(e.protocol)}</span><span>${esc(e.selection)}</span></button>`).join(""));
    host.querySelectorAll("button").forEach(b=>b.onclick=()=>showCase(filtered[Number(b.dataset.i)]));
  }
  f.onchange=e=>{selected[e.target.dataset.key]=e.target.value;render();};render();
  if(!scale)reefDiagnostics(main.querySelector("#diagnostics"));
}
function reefDiagnostics(panel){
  if(!D.reef.length)return;
  const cfg={run:0,protocol:"gcd",method:"kmeans",mode:"Absolute",color:"True genus"};
  function render(){
    const run=D.reef[cfg.run], data=run.protocols[cfg.protocol], methods=Object.keys(data.tables);
    if(!methods.includes(cfg.method))cfg.method=methods[0];
    const t=data.tables[cfg.method];
    html(panel,`<h2>Clustering diagnostics</h2><div class="filters">
     <label>Run<select data-setting="run">${D.reef.map((r,i)=>`<option value="${i}"${i==cfg.run?" selected":""}>${esc(r.run)}</option>`).join("")}</select></label>
     <label>Protocol<select data-setting="protocol">${["gcd","open_world"].map(p=>`<option ${p===cfg.protocol?"selected":""}>${p}</option>`).join("")}</select></label>
     ${[["method",methods],["mode",["Absolute","Row normalized"]],["color",["True genus","Predicted cluster","Survey","Known/novel"]]].map(([k,vals])=>
       `<label>${k}<select data-setting="${k}">${vals.map(v=>`<option ${v===cfg[k]?"selected":""}>${esc(v)}</option>`).join("")}</select></label>`).join("")}</div>
     <p>Purity ${pct(t.purity)} · ${esc(t.status)} · K=${run.k}</p><p>Occupancy before ${esc(t.occupancy[0]?.join(", "))} · after ${esc(t.occupancy[1]?.join(", "))}</p>
     <h3>True genus × predicted cluster</h3><div class="scroll"><table class="matrix"><thead><tr><th>Genus</th>${t.clusters.map(c=>`<th>${c}</th>`).join("")}</tr></thead><tbody>
     ${t.counts.map((row,i)=>`<tr><th>${esc(t.labels[i])}</th>${row.map(x=>{const fraction=x/row.reduce((a,b)=>a+b,0);return `<td style="background:rgba(15,102,125,${fraction*.6})">${cfg.mode==="Absolute"?x:pct(fraction)}</td>`;}).join("")}</tr>`).join("")}</tbody></table></div>
     <h3>Frozen feature PCA</h3><canvas id="pca" width="760" height="360" aria-label="PCA scatter plot"></canvas><div id="pcaLegend"></div>
     <h3>Inspected cluster members</h3><div id="clusterMembers"></div><h3>Accuracy by survey and genus</h3><div id="strata"></div><h3>Taxonomy and errors in inspected cases</h3><div id="taxa"></div><button id="clusterExport">Export clustering data</button>`);
    panel.querySelectorAll("[data-setting]").forEach(i=>i.onchange=()=>{cfg[i.dataset.setting]=i.value;render();});
    panel.querySelector("#clusterExport").onclick=()=>downloadJSON("clustering-"+cfg.protocol,{table:t,pca:data.pca});
    const color=p=>cfg.color==="Survey"?p[3]:cfg.color==="Known/novel"?p[4]:cfg.color==="Predicted cluster"?p[5][cfg.method]:p[2];
    const palette=["#336b86","#ab4b43","#328852","#73528f","#986b2e","#257f80","#ac5878","#687333"];
    const keys=options(data.pca.map(color));
    const ctx=panel.querySelector("#pca").getContext("2d");
    ctx.fillStyle="#f5f8f9";ctx.fillRect(0,0,760,360);
    ctx.strokeStyle="#b9c9d0";ctx.strokeRect(35,12,710,310);ctx.fillStyle="#425765";ctx.fillText("PC 1",365,345);ctx.fillText("PC 2",5,26);
    const x=data.pca.map(p=>p[0]),y=data.pca.map(p=>p[1]);
    const xmin=Math.min(...x),xmax=Math.max(...x),ymin=Math.min(...y),ymax=Math.max(...y);
    data.pca.forEach(p=>{ctx.globalAlpha=.68;ctx.fillStyle=palette[keys.indexOf(color(p))%palette.length];ctx.beginPath();
      ctx.arc(38+705*(p[0]-xmin)/(xmax-xmin||1),319-302*(p[1]-ymin)/(ymax-ymin||1),2.7,0,2*Math.PI);ctx.fill();});
    html(panel.querySelector("#pcaLegend"),keys.map((k,i)=>`<span style="color:${palette[i%palette.length]}">● ${esc(k)}</span>`).join(" · "));
    const cases=reefCases.filter(e=>e.run===run.run&&e.protocol===cfg.protocol&&e.methods[cfg.method]);
    const grouped=Object.groupBy?Object.groupBy(cases,e=>e.methods[cfg.method].cluster):cases.reduce((a,e)=>{(a[e.methods[cfg.method].cluster]??=[]).push(e);return a;},{});
    const items=Object.entries(grouped).flatMap(([cluster,members])=>{
      const sorted=[...members].sort((a,b)=>{
        const av=a.methods[cfg.method],bv=b.methods[cfg.method];
        return av.unit.includes("similarity")?bv.score-av.score:av.score-bv.score;
      });
      return [[cluster,"Closest inspected",sorted[0]],...(sorted.length>1?[[cluster,"Farthest inspected",sorted.at(-1)]]:[])];
    });
    html(panel.querySelector("#clusterMembers"),`<div class="tabs">${items.map(([c,k,e],j)=>`<button data-member="${j}">${c} · ${esc(k)} · ${esc(e.genus)}</button>`).join("")}</div>`);
    const previous=new Map(data.strata.filter(r=>r.method==="kmeans").map(r=>[r.survey+"|"+r.genus,r]));
    const strata=data.strata.filter(r=>r.method===cfg.method).map(r=>{
      const base=previous.get(r.survey+"|"+r.genus);
      return {...r,accuracy:r.correct/r.points,delta:base?(r.correct/r.points-base.correct/base.points)*100:null};
    });
    table(panel.querySelector("#strata"),[["Survey",r=>r.survey],["Genus",r=>r.genus],["Status",r=>classes[r.status]],
      ["Points",r=>r.points],["Correct",r=>r.correct],["Accuracy",r=>r.accuracy,pct],["Δ vs frozen K-means (pp)",r=>r.delta,v=>num(v,2)]],strata);
    const tree={};
    for(const e of cases){
      const [order,family,genus]=e.taxonomy;
      const slot=((tree[order]??={})[family]??={})[genus]??={total:0,error:0};
      slot.total++;
      slot.error+=Number(!e.methods[cfg.method].correct);
    }
    html(panel.querySelector("#taxa"),Object.entries(tree).map(([order,families])=>
      `<details open><summary>${esc(order)}</summary>${Object.entries(families).map(([family,genera])=>
      `<details style="margin-left:18px"><summary>${esc(family)}</summary><ul>${Object.entries(genera).map(([genus,n])=>
       `<li>${esc(genus)} · <span class="${n.error?"bad":"good"}">${n.error}/${n.total} inspection errors</span></li>`).join("")}</ul></details>`).join("")}</details>`).join(""));
    panel.querySelectorAll("[data-member]").forEach(b=>b.onclick=()=>showCase(items[Number(b.dataset.member)][2]));
  }
  render();
}
function datasets(){
  html(main,`<h1>Datasets and annotations</h1><p>Source-specific image rights govern the contents of the offline export.</p>
    <ul class="overview-list"><li>HARV crown identities and polygons · <a href="https://huggingface.co/datasets/weecology/neon-tree-crowns-dta">NEON Tree Crowns</a>. RGB from NEON camera mosaics, product DP3.30010.001. <a href="https://www.neonscience.org/usage-policies">NEON attribution and terms</a>. Pixel alignment is estimated between acquisitions.</li>
    <li>NEON benchmark scenes · <a href="https://doi.org/10.5281/zenodo.5914554">published imagery and crown boxes</a>. Same-raster correspondence derives from crop geometry.</li>
    <li>BCI · <a href="https://huggingface.co/datasets/sulagnasaharasha/bci-temporal">published temporal crown crops</a>. Polygon identity supports retrieval. Landmark annotations are unavailable.</li>
    <li>ReefNet · <a href="https://huggingface.co/datasets/ReefNet/ReefNet-1.0">published annotation release</a>. Third-party photographs and decoded crops are excluded pending source-specific clearance.</li>
    <li>Coralscapes V2 · <a href="https://josauder.github.io/coralscapesv2/">Sauder et al., Apache 2.0</a>. Segmentation overlays use a consistent recolored class palette.</li></ul>
    ${D.datasets.map(r=>`<details><summary>${esc(r.run)}</summary><pre>${esc(JSON.stringify(r.stats,null,2))}</pre></details>`).join("")}`);
}
function history(){
  html(main,`<h1>Experiment history</h1><p class="muted">Recorded metrics and failure markers from preserved logs. Original logs stay on scratch.</p><div id="hist"></div>`);
  table(main.querySelector("#hist"),[["Project",r=>r.project],["Run or log",r=>r.run],["Status",r=>r.status],
    ["Backbone",r=>r.backbone],["Seed",r=>r.seed],["Provenance",r=>r.source]],D.history);
}
function overview(){
  html(main,`<h1>Research explorer</h1>
    <p>${(D.summary_counts?.scale??D.scale.examples.length)} tree case views · ${(D.summary_counts?.reef??reefCases.length)} ReefNet point views · ${(D.summary_counts?.segmentation??D.segmentation.length)} Coralscapes frames · ${(D.summary_counts?.metrics??D.metrics.length)} method/result rows</p>
    <h2>ScaleDINO</h2><ul class="overview-list">
      <li>Compare same-raster crop transforms with the independent HARV 2019→2022 acquisition. Per-point lines, shared geometry, spatial error and image-only versus geospatial scores are available in each aligned case.</li>
      <li>BCI masked retrieval includes a mask-only control. HARV includes a map-coordinate control. The controls measure how much identity information is already present in those inputs.</li>
      <li>Satellite correspondence and retrieval use separate projection blends, 0.25 and 1.00. The blend changes the measurement being compared.</li></ul>
    <h2>CoralDiscovery</h2><ul class="overview-list">
      <li>Survey-benchmark frozen clustering, known-only CE, residual and reseeding runs share the same held-out split. Compare class-normalized confusion, per-genus accuracy and assignment occupancy.</li>
      <li>The expanded survey training proxy retained K=4. Inspect the GCD and fully unseen evaluations independently. Hungarian mapping is retrospective and is shown alongside the raw cluster ID.</li></ul>
    <h2>Measured controls</h2><div id="diagnosticEvidence"></div>
    <h2>Validation and promotion</h2>
    ${(D.validations||[]).map(v=>`<details><summary>${esc(v.run)} · ${esc(v.data.selected||"No candidate promoted")}</summary><pre>${esc(JSON.stringify(v.data,null,2))}</pre></details>`).join("")}
    ${(D.overnight_figures||[]).map(fig=>`<details><summary>${esc(fig.name)}</summary><img style="max-width:100%" loading="lazy" src="${fig.image}" alt="Recorded overnight held-out results"><p><a download="${esc(fig.name.split("/").at(-1))}" href="${fig.image}">Download figure</a></p></details>`).join("")}
    <h2>Selected figures</h2>
    ${D.figures.map((f,i)=>`<p>${esc(f.title)} · <a download="${esc(f.title)}.pdf" href="${f.pdf}">PDF</a> · <a download="${esc(f.title)}.svg" href="${f.svg}">SVG</a> · <a download="${esc(f.title)}.png" href="${f.png}">PNG · 300 dpi</a> · <button data-figure="${i}">JSON</button></p>`).join("")}`);
  const f=D.focus||{};
  const hv=f.harv_large?.results?.["2019-2022"],bc=f.bci,sv=f.surveys;
  const evidence=[];
  if(hv){
    const c=hv.correspondence;
    for(const method of ["frozen","position_only","geospatial"]){
      evidence.push(["HARV 2019→2022","PCK at 0.50 m · "+method.replaceAll("_"," "),pct(c[method].pck["0.5"])]);
    }
    evidence.push(["HARV 2019→2022","Registration median residual",num(hv.registration.median_error_m)+" m"]);
  }
  if(bc?.matching){
    evidence.push(["BCI temporal","Identical downsampled masks",String(bc.identical_downsampled_masks??"—")+" / "+bc.pairs],
      ["BCI temporal","Mask-only Recall@1",pct(bc.matching.mask_only.recall_at_1)]);
  }
  if(sv?.proxy_validation){
    for(const [k,v] of Object.entries(sv.proxy_validation)){
      evidence.push(["ReefNet survey training proxy","K="+k,pct(v.mean)]);
    }
    const genera=f.survey_cohort?.splits?.test?.genera;
    if(genera){
      const [genus,points]=Object.entries(genera).sort((a,b)=>b[1]-a[1])[0];
      evidence.push(["ReefNet survey test",genus+" share of labeled points",pct(points/f.survey_cohort.splits.test.points)]);
    }
  }
  table(main.querySelector("#diagnosticEvidence"),[["Dataset",v=>v[0]],["Measurement",v=>v[1]],["Value",v=>v[2]]],evidence);
  main.querySelectorAll("[data-figure]").forEach(b=>b.onclick=()=>downloadJSON(D.figures[b.dataset.figure].title,D.figures[b.dataset.figure].data));
}
function architectureCampaign(){
  const rows=D.architectures||[];
  html(main,'<h1>Architecture campaign</h1><p class="muted">Roan van Blanken · Pilot and training-site validation; held-out rows are labeled separately.</p><div id="architectureFilters" class="filters"></div><div id="architectureResults"></div><h2>Selection and seed statistics</h2><pre id="archStats"></pre><h2>Scheduler and budget</h2><pre id="archScheduler"></pre>');
  const gates=rows.filter(r=>r.family==="pareto-gates");
  function plot(title,points,xLabel,yLabel){
    if(!points.length)return;
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),min=Math.min(...xs),bottom=Math.min(...ys);
    const x=v=>45+390*(v-min)/(Math.max(...xs)-min||1), y=v=>145-125*(v-bottom)/(Math.max(...ys)-bottom||1);
    const section=document.createElement("section");
    section.innerHTML='<h2>'+esc(title)+'</h2><svg viewBox="0 0 480 185" width="480" role="img"><path d="M45 15V145H445" fill="none" stroke="currentColor"/>'+points.map(p=>'<circle r="4" fill="steelblue" cx="'+x(p[0])+'" cy="'+y(p[1])+'"><title>'+esc(p[2])+' '+num(p[0])+' / '+num(p[1])+'</title></circle>').join('')+'<text x="50" y="175" fill="currentColor">'+esc(xLabel)+' · '+esc(yLabel)+'</text></svg>';
    main.append(section);
  }
  plot("Discovery trade-offs",gates.map(r=>[r.metrics.novel_macro,r.metrics.ari,r.run]),"Horizontal: novel macro recall","vertical: ARI");
  for(const row of rows.filter(r=>r.curve?.length)){
    const k=Number.isFinite(row.curve[0].miou)?"miou":"mrr";
    plot(row.family+" · "+row.run,row.curve.filter(e=>Number.isFinite(e[k])).map(e=>[e.epoch,e[k],row.run]),"Horizontal: epoch","vertical: "+k);
  }
  if(D.literature?.length){
    const section=document.createElement("section");
    const title=document.createElement("h2");title.textContent="Methods and literature";section.append(title);
    for(const ref of D.literature){const p=document.createElement("p");const a=document.createElement("a");a.href=ref.url;a.textContent=ref.title;p.append(a);section.append(p);}
    main.append(section);
  }
  main.querySelector("#archStats").textContent=JSON.stringify({prior:D.focus?.architecture_selection_v2||D.focus?.architecture_selection||{},deep:D.focus?.deep_selection||{},hybrid:D.focus?.hybrid_selection||{}},null,2);
  main.querySelector("#archScheduler").textContent=JSON.stringify(D.focus?.architecture_campaign||{},null,2);
  const filters=main.querySelector("#architectureFilters");
  const values={Family:rows.map(r=>r.family),Dataset:rows.map(r=>r.config?.dataset),Backbone:rows.map(r=>r.config?.backbone),
    Seed:rows.map(r=>r.config?.seed),Method:rows.map(r=>r.config?.mode||r.config?.architecture),Sample:rows.flatMap(r=>(r.examples||[]).map(e=>e.id))};
  html(filters,Object.entries(values).map(([label,v])=>filterControl(label,v)).join(""));
  function render(){
    const f=Object.fromEntries([...filters.querySelectorAll("select")].map(el=>[el.dataset.key,el.value]));
    const selected=rows.filter(r=>(!f.Family||r.family===f.Family)&&(!f.Dataset||r.config?.dataset===f.Dataset)&&
      (!f.Backbone||r.config?.backbone===f.Backbone)&&(!f.Seed||String(r.config?.seed)===f.Seed)&&
      (!f.Method||(r.config?.mode||r.config?.architecture)===f.Method));
    const host=main.querySelector("#architectureResults");
    html(host,'<div id="architectureTable"></div><h2>Predictions</h2><p class="muted">Segmentation panels ordered RGB, ground truth, prediction, error, confidence.</p><div id="architectureImages"></div>');
    table(host.querySelector("#architectureTable"),[["Run",r=>r.run],["Protocol",r=>r.family],
      ["Recall@1",r=>pct(r.metrics?.recall_at_1)],["MRR",r=>num(r.metrics?.mrr)],
      ["Novel macro",r=>pct(r.metrics?.novel_macro)],["ARI",r=>num(r.metrics?.ari)],
      ["NMI",r=>num(r.metrics?.nmi)],["mIoU",r=>pct(r.metrics?.miou)],
      ["Dice",r=>pct(r.metrics?.dice)],["Boundary F1",r=>pct(r.metrics?.boundary_f1)]],selected);
    const gallery=host.querySelector("#architectureImages");
    for(const row of selected.filter(r=>r.examples?.length)){
      const details=document.createElement("details");details.open=Boolean(f.Sample);
      const summary=document.createElement("summary");summary.textContent=row.run;details.append(summary);
      for(const example of row.examples.filter(e=>!f.Sample||e.id===f.Sample)){
        const caption=document.createElement("p");caption.textContent=example.id+" · mIoU "+pct(example.metrics?.miou)+" · Boundary F1 "+pct(example.metrics?.boundary_f1);
        const img=document.createElement("img");img.loading="lazy";img.style.width="100%";img.src=example.image;details.append(caption,img);
      }
      gallery.append(details);
    }
  }
  filters.querySelectorAll("select").forEach(s=>s.onchange=render);render();
}
let navigationVersion=0;
async function navigate(i){
  const version=++navigationVersion;
  if(typeof loadResearchSections==="function"){
    const sections=[
      ["summary_counts","focus","validations","figures","overnight_figures"],
      ["metrics","metric_names"],["scale","assets"],["metrics","metric_names","reef"],
      ["reef","segmentation","assets"],["metrics","metric_names"],["datasets"],["history"],
      ["architectures","focus","literature"]];
    main.textContent="Loading research results…";
    try{await loadResearchSections(sections[i]);}catch(error){main.textContent="Loading failed: "+error.message;return;}
    if(version!==navigationVersion)return;
  }
  initializeCases();
  nav.querySelectorAll("button").forEach((b,j)=>j===i?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current"));
  if(dialog.open)dialog.close();
  const render=[overview,()=>quantitative("ScaleDINO"),()=>qualitative(true),()=>quantitative("CoralDiscovery"),
    ()=>qualitative(false),()=>quantitative(null,true),datasets,history,architectureCampaign];
  render[i]();
}
html(nav,pages.map((label,i)=>`<button data-page="${i}">${label}</button>`).join(""));
nav.querySelectorAll("button").forEach(b=>b.onclick=()=>navigate(Number(b.dataset.page)));
document.querySelector("#close").onclick=()=>dialog.close();
navigate(pages.length-1);

})().catch(e=>{document.querySelector("main").textContent="Loading failed: "+e.message});