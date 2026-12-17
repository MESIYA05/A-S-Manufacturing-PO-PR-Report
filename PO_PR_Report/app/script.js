/* Report link names (from the .ds file) */
var REPORTS = {
	po:     "All_Purchase_Orders",
	poLine: "PO_Line_Items_SF_Report",
	pr:     "Purchase_Receive_Report",
	prLine: "PR_Line_Items_SF_Report",
	vendor: "All_Vendors"
};
var VENDOR_COUNT = 0;
var APP_LINK_NAME = "a-s-manufacturing";
var APP = null, MODEL = [], PRS = [], charts = {};
var MON = {Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};
var MNAME = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
var COL = {pri:"#2f78d0",ok:"#2e9e5b",warn:"#e0a21a",red:"#d64545",cyan:"#16b3d4",mut:"#9aa7c2"};

function $(id){ return document.getElementById(id); }
function txt(v){ if(v==null) return ""; if(typeof v==="object") return v.display_value || v.zc_display_value || ""; return String(v); }
function lid(v){ if(v==null) return ""; if(typeof v==="object") return String(v.ID || v.id || ""); return String(v); }
function num(v){ var n = parseFloat(txt(v).replace(/[^0-9.\-]/g,"")); return isNaN(n) ? 0 : n; }
function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];}); }
function money(n){ return "₹" + Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:2}); }
function qty(n){ return Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:3}); }
function parseDate(v){
	var s = txt(v).trim(); if(!s) return null;
	var m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
	if(m) return new Date(+m[3], MON[m[2]], +m[1]);
	m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if(m) return new Date(+m[1], +m[2]-1, +m[3]);
	var d = new Date(s); return isNaN(d) ? null : d;
}
function fmtDate(d){ return d ? ("0"+d.getDate()).slice(-2)+"-"+MNAME[d.getMonth()]+"-"+d.getFullYear() : "-"; }
function badge(s){
	var c = s==="Received" ? "received" : s==="Partially Received" ? "partial" : "notreceived";
	return '<span class="badge badge-'+c+'">'+esc(s)+'</span>';
}
function showError(msg){ var l=$("loading"); l.style.display="block"; l.className="loading err"; l.textContent=msg; $("dashboard").style.display="none"; }

/* ---------- data layer (works with whichever SDK method exists) ---------- */
function withTimeout(p, ms, label){
	return new Promise(function(res, rej){
		var t = setTimeout(function(){ rej(new Error(label+" timed out after "+(ms/1000)+"s")); }, ms);
		p.then(function(v){ clearTimeout(t); res(v); }, function(e){ clearTimeout(t); rej(e); });
	});
}
function callGet(cfg){
	return ZOHO.CREATOR.DATA.getRecords(cfg);
}
async function fetchAll(report){
	var out = [], cursor = null, page = 1, guard = 0;
	while(guard++ < 100){
		var cfg = {app_name:APP, report_name:report, max_records:200};
		if(cursor) cfg.record_cursor = cursor; else cfg.page = page;
		var r = await withTimeout(Promise.resolve(callGet(cfg)), 25000, report);
		if(r && r.code && r.code !== 3000 && r.code !== 200) throw new Error(report+": "+(r.message||JSON.stringify(r)));
		var d = (r && r.data) || [];
		out = out.concat(d);
		if(r && r.record_cursor){ cursor = r.record_cursor; continue; }
		if(d.length < 200) break;
		page++;
	}
	return out;
}
async function load(){
	$("loading").className="loading"; $("loading").textContent="Loading live data from Creator..."; $("loading").style.display="block";
	try{
		if(!APP){ APP = APP_LINK_NAME; }
		var res = await Promise.all([REPORTS.po,REPORTS.poLine,REPORTS.pr,REPORTS.prLine,REPORTS.vendor].map(fetchAll));
		VENDOR_COUNT = res[4].length;
		build(res[0],res[1],res[2],res[3]);
		$("loading").style.display="none"; $("dashboard").style.display="block";
		render();
	}catch(e){ showError("Failed to load live data:\n"+(e && e.message ? e.message : JSON.stringify(e))); }
}

/* ---------- join PO + PR ---------- */
function build(po, poLine, pr, prLine){
	var linesByPO = {}, prByPO = {}, prLinesByPR = {};
	function put(map,key,val){ if(key){ (map[key]=map[key]||[]).push(val); } }
	poLine.forEach(function(l){ put(linesByPO,lid(l.Purchase_Order),l); var d=txt(l.Purchase_Order); if(d && d!==lid(l.Purchase_Order)) put(linesByPO,"n:"+d,l); });
	pr.forEach(function(r){ put(prByPO,lid(r.Purchase_Order_No),r); var d=txt(r.Purchase_Order_No); if(d && d!==lid(r.Purchase_Order_No)) put(prByPO,"n:"+d,r); });
	prLine.forEach(function(l){ put(prLinesByPR,lid(l.Purchase_Receive),l); var d=txt(l.Purchase_Receive); if(d && d!==lid(l.Purchase_Receive)) put(prLinesByPR,"n:"+d,l); });
	function pick(map,id,name){ var a=map[id]; return (a&&a.length)?a:(map["n:"+name]||[]); }
	var today = new Date(); today.setHours(0,0,0,0);
	PRS = [];
	MODEL = po.map(function(p){
		var vendor = txt(p.Vendor_Name) || "Unknown Vendor";
		var lines = pick(linesByPO,p.ID,txt(p.PO_Number)).map(function(l){ return {product:txt(l.Product),qty:num(l.Order_Qty),recv:0}; });
		var prs = pick(prByPO,p.ID,txt(p.PO_Number)).map(function(r){
			var rl = pick(prLinesByPR,r.ID,txt(r.Receive_No)).map(function(x){ return {product:txt(x.Product),rec:num(x.Received_Qty)}; });
			rl.forEach(function(x){ lines.forEach(function(l){ if(l.product===x.product){ l.recv+=x.rec; } }); });
			var o = {no:txt(r.Receive_No),po:txt(p.PO_Number),vendor:vendor,date:parseDate(r.Receive_Date),wh:txt(r.Warehouse)||"Unassigned",
				qty:rl.reduce(function(a,b){return a+b.rec;},0)};
			PRS.push(o); return o;
		});
		var ordQty = lines.reduce(function(a,b){return a+b.qty;},0), recQty = prs.reduce(function(a,b){return a+b.qty;},0);
		var total = num(p.Grand_Total), ratio = ordQty ? Math.min(recQty/ordQty,1) : 0;
		var status = txt(p.Status) || (ordQty>0&&recQty>=ordQty ? "Received" : recQty>0 ? "Partially Received" : "Not Received");
		var exp = parseDate(p.Expected_Delivery_Date);
		return {po:txt(p.PO_Number),date:parseDate(p.PO_Date),vendor:vendor,status:status,exp:exp,total:total,ordQty:ordQty,recQty:recQty,
			pend:Math.max(ordQty-recQty,0),ratio:ratio,recValue:total*ratio,lines:lines,prs:prs,
			overdue:!!(exp && exp<today && status!=="Received")};
	});
	var vs = {}; MODEL.forEach(function(m){ vs[m.vendor]=1; });
	$("fVendor").innerHTML = '<option value="">All vendors</option>' + Object.keys(vs).sort().map(function(v){return "<option>"+esc(v)+"</option>";}).join("");
}
function filtered(){
	var v=$("fVendor").value, s=$("fStatus").value, f=$("fFrom").value?new Date($("fFrom").value):null, t=$("fTo").value?new Date($("fTo").value):null;
	return MODEL.filter(function(m){
		return (!v||m.vendor===v)&&(!s||m.status===s)&&(!f||(m.date&&m.date>=f))&&(!t||(m.date&&m.date<=t));
	});
}

/* ---------- charts ---------- */
window.Apex = {chart:{fontFamily:"Lato, Segoe UI, Arial, sans-serif",toolbar:{show:false},animations:{speed:700}},grid:{borderColor:"#e6ebf4"}};
function draw(id, opts){
	if(charts[id]) charts[id].destroy();
	charts[id] = new ApexCharts($(id), opts); charts[id].render();
}
function groupBy(arr, keyFn, init, addFn){
	var o = {}; arr.forEach(function(x){ var k=keyFn(x); if(k==null) return; o[k]=o[k]||init(); addFn(o[k],x); }); return o;
}
function render(){
	var V = filtered(), ids = {};
	V.forEach(function(m){ ids[m.po]=1; });
	var P = PRS.filter(function(r){ return ids[r.po]; });
	var totalVal = V.reduce(function(a,b){return a+b.total;},0), recVal = V.reduce(function(a,b){return a+b.recValue;},0);
	var ordQ = V.reduce(function(a,b){return a+b.ordQty;},0), recQ = V.reduce(function(a,b){return a+b.recQty;},0);
	var cnt = function(s){ return V.filter(function(m){return m.status===s;}).length; };
	var over = V.filter(function(m){return m.overdue;}).length;
	var lead = [], lt = 0;
	V.forEach(function(m){ var d = m.prs.map(function(r){return r.date;}).filter(Boolean).sort(function(a,b){return a-b;})[0];
		if(m.date && d){ lead.push((d-m.date)/864e5); } });
	lead.forEach(function(x){ lt+=x; });
	var vendorsInView = {}; V.forEach(function(m){ vendorsInView[m.vendor]=1; });
	var totalVendors = ($("fVendor").value ? 1 : (VENDOR_COUNT || Object.keys(vendorsInView).length));
	var K = [
		["Total Purchase Order",V.length,"Purchase orders",COL.pri,"🧾"],
		["PO value",money(totalVal),"Grand total",COL.pri,"💰"],
		["Received value",money(recVal),"Pro-rated by qty",COL.ok,"✅"],
		["Pending value",money(totalVal-recVal),"Yet to receive",COL.warn,"⏳"],
		["Total Purchase receives",P.length,"Goods receipt records",COL.cyan,"📦"],
		["Total Vendors",totalVendors,"Registered suppliers",COL.pri,"🏭"],
		["Total Purchase Received",cnt("Received"),"POs fully received",COL.ok,"📥"],
		["Total Partially Received",cnt("Partially Received"),"POs partly received",COL.warn,"🔄"]
	];
	$("kpis").innerHTML = K.map(function(k){ return '<div class="kpi" style="--c:'+k[3]+'"><div class="ico">'+k[4]+'</div><div><small>'+k[0]+'</small><b>'+k[1]+'</b><span>'+k[2]+'</span></div></div>'; }).join("");

	// donut: PO status
	var donutOpts = function(h){ return {chart:{type:"donut",height:h},stroke:{width:3,colors:["#fff"]},legend:{position:"bottom",markers:{radius:12}},dataLabels:{enabled:true,dropShadow:{enabled:false}},
		fill:{type:"gradient",gradient:{shade:"light",type:"vertical",opacityFrom:1,opacityTo:.82}},
		plotOptions:{pie:{donut:{size:"72%",labels:{show:true,name:{offsetY:-4},value:{fontSize:"26px",fontWeight:700,offsetY:4}}}}}}; };
	var o1 = donutOpts(290); o1.series=[cnt("Received"),cnt("Partially Received"),cnt("Not Received")]; o1.labels=["Received","Partially Received","Not Received"]; o1.colors=[COL.ok,COL.warn,COL.red];
	o1.plotOptions.pie.donut.labels.total={show:true,label:"Total POs",color:"#6f7b97"}; draw("chStatus",o1);
	var wh = groupBy(P,function(r){return r.wh;},function(){return {c:0};},function(o){o.c++;});
	var o2 = donutOpts(290); o2.series=Object.keys(wh).map(function(k){return wh[k].c;}); o2.labels=Object.keys(wh); o2.colors=[COL.pri,COL.cyan,"#7b61ff",COL.warn,COL.mut];
	o2.noData={text:"No receives"}; o2.plotOptions.pie.donut.labels.total={show:true,label:"Receives",color:"#6f7b97"}; draw("chWh",o2);
	var pctAll = +(ordQ?recQ/ordQ*100:0).toFixed(1);
	draw("chRadial",{chart:{type:"radialBar",height:290},series:[pctAll],labels:["Qty received"],
		fill:{type:"gradient",gradient:{shade:"dark",type:"horizontal",gradientToColors:["#7ddaf2"],stops:[0,100]}},colors:[COL.ok],stroke:{lineCap:"round"},
		plotOptions:{radialBar:{startAngle:-135,endAngle:135,hollow:{size:"62%"},track:{background:"#edf1f8"},
			dataLabels:{name:{offsetY:22,color:"#6f7b97",fontSize:"13px"},value:{offsetY:-18,fontSize:"30px",fontWeight:700,formatter:function(v){return v+"%";}}}}}});

	// monthly
	var mo = {};
	function slot(d){ var k=d.getFullYear()*100+d.getMonth(); mo[k]=mo[k]||{po:0,pv:0,rv:0,pr:0,label:MNAME[d.getMonth()]+" "+d.getFullYear()}; return mo[k]; }
	V.forEach(function(m){ if(m.date){ var s=slot(m.date); s.po++; s.pv+=m.total; s.rv+=m.recValue; } });
	P.forEach(function(r){ if(r.date){ slot(r.date).pr++; } });
	var keys = Object.keys(mo).sort(), labels = keys.map(function(k){return mo[k].label;});
	draw("chMonthLine",{chart:{type:"area",height:310},stroke:{curve:"smooth",width:3},colors:[COL.pri,COL.ok],
		fill:{type:"gradient",gradient:{shadeIntensity:1,opacityFrom:.4,opacityTo:.02,stops:[0,95]}},markers:{size:4,strokeWidth:2,strokeColors:"#fff"},
		series:[{name:"PO value",data:keys.map(function(k){return Math.round(mo[k].pv);})},{name:"Received value",data:keys.map(function(k){return Math.round(mo[k].rv);})}],
		xaxis:{categories:labels},yaxis:{labels:{formatter:function(v){return money(v);}}},legend:{position:"top",horizontalAlign:"right"},dataLabels:{enabled:false},tooltip:{shared:true,y:{formatter:money}}});
	draw("chMonthCnt",{chart:{type:"line",height:310,stacked:false},colors:[COL.pri,COL.cyan],dataLabels:{enabled:true,enabledOnSeries:[0],offsetY:-8,style:{colors:["#1b2540"],fontSize:"11px"},background:{enabled:false}},
		stroke:{width:[0,4],curve:"smooth"},markers:{size:[0,5],strokeWidth:2,strokeColors:"#fff"},
		plotOptions:{bar:{columnWidth:"46%",borderRadius:8,dataLabels:{position:"top"}}},
		fill:{type:["gradient","solid"],gradient:{shade:"light",type:"vertical",gradientToColors:["#8ec5ff"],opacityFrom:1,opacityTo:.85}},
		series:[{name:"Purchase orders",type:"column",data:keys.map(function(k){return mo[k].po;})},{name:"Receives",type:"line",data:keys.map(function(k){return mo[k].pr;})}],
		xaxis:{categories:labels},yaxis:{labels:{formatter:function(v){return Math.round(v);}}},legend:{position:"top",horizontalAlign:"right",markers:{radius:12}},grid:{strokeDashArray:4}});

	// vendors
	var vd = groupBy(V,function(m){return m.vendor;},function(){return {t:0,o:0,r:0};},function(o,m){o.t+=m.total;o.o+=m.ordQty;o.r+=m.recQty;});
	var vt = Object.keys(vd).sort(function(a,b){return vd[b].t-vd[a].t;}).slice(0,10);
	draw("chVendor",{chart:{type:"bar",height:340},plotOptions:{bar:{horizontal:true,borderRadius:6,borderRadiusApplication:"end",barHeight:"58%",distributed:true}},legend:{show:false},
		colors:[COL.pri,"#4a90e2","#63a4ea","#7bb7f0","#8ec5ff"],dataLabels:{enabled:true,formatter:money,style:{fontSize:"11px"}},grid:{strokeDashArray:4},
		fill:{type:"gradient",gradient:{shade:"light",type:"horizontal",opacityFrom:1,opacityTo:.8}},
		series:[{name:"PO value",data:vt.map(function(k){return Math.round(vd[k].t);})}],xaxis:{categories:vt,labels:{formatter:function(v){return money(v);}}},tooltip:{y:{formatter:money}}});
	var vf = Object.keys(vd).filter(function(k){return vd[k].o;}).sort(function(a,b){return vd[b].r/vd[b].o-vd[a].r/vd[a].o;}).slice(0,8);
	var vfv = vf.map(function(k){return +(vd[k].r/vd[k].o*100).toFixed(1);});
	draw("chVendorFul",{chart:{type:"bar",height:340,stacked:true,stackType:"100%"},plotOptions:{bar:{horizontal:true,borderRadius:8,borderRadiusApplication:"around",barHeight:"46%"}},
		colors:[COL.ok,"#e7ecf5"],stroke:{width:0},legend:{position:"top",horizontalAlign:"right",markers:{radius:12}},
		fill:{type:["gradient","solid"],gradient:{shade:"light",type:"horizontal",gradientToColors:["#7ddaf2"],opacityFrom:1,opacityTo:1}},
		dataLabels:{enabled:true,enabledOnSeries:[0],formatter:function(v,o){return vfv[o.dataPointIndex]+"%";},style:{colors:["#fff"],fontSize:"11px"}},
		series:[{name:"Received",data:vfv},{name:"Remaining",data:vfv.map(function(x){return +(100-x).toFixed(1);})}],
		xaxis:{categories:vf,labels:{show:false},axisBorder:{show:false},axisTicks:{show:false}},grid:{show:false},
		tooltip:{y:{formatter:function(v){return v+"%";}}}});

	// products
	var pd = {}; V.forEach(function(m){ m.lines.forEach(function(l){ var k=l.product||"-"; pd[k]=pd[k]||{o:0,r:0}; pd[k].o+=l.qty; pd[k].r+=l.recv; }); });
	var pt = Object.keys(pd).sort(function(a,b){return pd[b].o-pd[a].o;}).slice(0,12);
	draw("chProd",{chart:{type:"bar",height:340},plotOptions:{bar:{borderRadius:6,columnWidth:"52%"}},grid:{strokeDashArray:4},colors:[COL.pri,COL.ok,COL.warn],dataLabels:{enabled:false},legend:{position:"top"},
		series:[{name:"Ordered",data:pt.map(function(k){return pd[k].o;})},{name:"Received",data:pt.map(function(k){return pd[k].r;})},
			{name:"Pending",data:pt.map(function(k){return Math.max(pd[k].o-pd[k].r,0);})}],xaxis:{categories:pt}});

	// tables
	var ov = V.filter(function(m){return m.status!=="Received";}).sort(function(a,b){return (a.exp||1e15)-(b.exp||1e15);}).slice(0,25);
	$("tOver").tBodies[0].innerHTML = ov.length ? ov.map(function(m){
		return "<tr><td>"+esc(m.po)+"</td><td>"+esc(m.vendor)+'</td><td class="'+(m.overdue?"over":"")+'">'+fmtDate(m.exp)+"</td><td>"+qty(m.pend)+"</td><td>"+badge(m.status)+"</td></tr>";
	}).join("") : '<tr><td colspan="5">Nothing pending</td></tr>';
	var rp = P.slice().sort(function(a,b){return (b.date||0)-(a.date||0);}).slice(0,25);
	$("tPR").tBodies[0].innerHTML = rp.length ? rp.map(function(r){
		return "<tr><td>"+esc(r.no)+"</td><td>"+esc(r.po)+"</td><td>"+esc(r.vendor)+"</td><td>"+fmtDate(r.date)+"</td><td>"+qty(r.qty)+"</td></tr>";
	}).join("") : '<tr><td colspan="5">No receives</td></tr>';
}

["fVendor","fStatus","fFrom","fTo"].forEach(function(i){ $(i).addEventListener("change",render); });
$("bReset").onclick = function(){ ["fVendor","fStatus","fFrom","fTo"].forEach(function(i){$(i).value="";}); render(); };
$("bRefresh").onclick = load;
load();
