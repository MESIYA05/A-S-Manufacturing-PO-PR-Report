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
var APP = null, MODEL = [], PRS = [], ORPHAN_PR_LINES = [], ALL_OVER = [], ALL_PR = [], charts = {};
var MON = {Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};
var MNAME = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
var COL = {pri:"#2563eb",ok:"#10b981",warn:"#f59e0b",red:"#ef4444",cyan:"#06b6d4",indigo:"#6366f1",violet:"#7c3aed",mut:"#94a3b8"};
var REDUCED_MOTION = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function $(id){ return document.getElementById(id); }
function txt(v){
	if(v==null) return "";
	if(typeof v==="object") return String(v.zc_display_value || v.display_value || v.value || "").replace(/\s+/g," ").trim();
	return String(v).replace(/\s+/g," ").trim();
}
function lid(v){
	if(v==null) return "";
	if(typeof v==="object") return String(v.ID || v.id || v.zc_id || "").trim();
	return String(v).trim();
}
function num(v){ var n = parseFloat(txt(v).replace(/[^0-9.\-]/g,"")); return isNaN(n) ? 0 : n; }
function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];}); }
var AED_SVG = '<svg class="aed-sym" viewBox="0 0 24 24" aria-label="AED" role="img"><path d="M7.5 4.2h5.2a7.8 7.8 0 0 1 0 15.6H7.5V4.2Z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M3.5 9.8h10.8M3.5 14.2h10.8" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>';
function money(n){ return "AED " + Number(n||0).toLocaleString("en-AE",{maximumFractionDigits:2}); }
function moneyHtml(n){ return AED_SVG + "<span>" + esc(Number(n||0).toLocaleString("en-AE",{maximumFractionDigits:2})) + "</span>"; }
function compactMoney(n){
	var v = Number(n||0), abs = Math.abs(v), s = v < 0 ? "-" : "";
	if(abs === 0) return "0";
	if(abs >= 1e6) return s + "AED " + +(abs/1e6).toFixed(1) + "M";
	if(abs >= 1e3) return s + "AED " + +(abs/1e3).toFixed(1) + "K";
	return s + "AED " + Math.round(abs);
}
function compactMoneyHtml(n){
	var v = Number(n||0), abs = Math.abs(v), s = v < 0 ? "-" : "";
	if(abs === 0) return "0";
	var val = abs >= 1e6 ? (+(abs/1e6).toFixed(1) + "M") : abs >= 1e3 ? (+(abs/1e3).toFixed(1) + "K") : String(Math.round(abs));
	return (s ? esc(s) : "") + AED_SVG + "<span>" + esc(val) + "</span>";
}
function qty(n){ return Number(n||0).toLocaleString("en-AE",{maximumFractionDigits:3}); }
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
		if(r && r.code === 3100) break;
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
		setTimeout(function(){ try{ render(); }catch(e){ showError("Render error:\n"+e.message); } },60);
	}catch(e){ showError("Failed to load live data:\n"+(e && e.message ? e.message : JSON.stringify(e))); }
}

/* ---------- join PO + PR ---------- */
function build(po, poLine, pr, prLine){
	var linesByPO = {}, poLineById = {}, prLinesByPR = {}, prLineById = {};
	function put(map,key,val){ if(key){ (map[key]=map[key]||[]).push(val); } }
	function normKey(s){ return String(s||"").replace(/\s+/g," ").trim().toLowerCase(); }
	function dedupById(arr){
		var seen = {}, out = [];
		arr.forEach(function(item){
			var id = lid(item);
			if(id){ if(seen[id]) return; seen[id]=1; }
			out.push(item);
		});
		return out;
	}

	poLine.forEach(function(l){
		var id = lid(l); if(id) poLineById[id] = l;
		var pid = lid(l.Purchase_Order), pname = txt(l.Purchase_Order);
		put(linesByPO, pid, l);
		if(pname && pname !== pid) put(linesByPO, "n:" + normKey(pname), l);
	});
	prLine.forEach(function(l){
		var id = lid(l); if(id) prLineById[id] = l;
		var prid = lid(l.Purchase_Receive), prname = txt(l.Purchase_Receive);
		put(prLinesByPR, prid, l);
		if(prname && prname !== prid) put(prLinesByPR, "n:" + normKey(prname), l);
	});

	function pick(map,id,name){
		var a = id ? (map[id] || []) : [];
		var b = name ? (map["n:" + normKey(name)] || []) : [];
		return dedupById(a.concat(b));
	}

	var usedPRLineIds = {};
	PRS = pr.map(function(r){
		var rId = lid(r), rNo = txt(r.Receive_No);
		var matched = pick(prLinesByPR, rId, rNo);
		if(Array.isArray(r.PR_Line_Items)){
			r.PR_Line_Items.forEach(function(sub){
				var sid = lid(sub);
				if(sid && prLineById[sid]) matched.push(prLineById[sid]);
				else if(sub && typeof sub === "object" && (sub.Received_Qty !== undefined || sub.Product !== undefined)) matched.push(sub);
			});
			matched = dedupById(matched);
		}
		var rl = matched.map(function(x){
			var xid = lid(x); if(xid) usedPRLineIds[xid] = 1;
			return {
				id: xid,
				productId: lid(x.Product),
				product: txt(x.Product) || "-",
				ord: num(x.Ordered_Qty),
				rec: num(x.Received_Qty),
				pend: num(x.Pending_Qty)
			};
		});
		return {
			id: rId,
			no: rNo || (rId ? "PR-" + rId : "-"),
			poId: lid(r.Purchase_Order_No),
			po: txt(r.Purchase_Order_No),
			vendor: txt(r.Vendor),
			date: parseDate(r.Receive_Date),
			wh: txt(r.Warehouse) || "Unassigned",
			lines: rl,
			qty: rl.reduce(function(a,b){ return a + b.rec; }, 0),
			matchedPO: false
		};
	});

	ORPHAN_PR_LINES = prLine.filter(function(x){
		var xid = lid(x);
		return !xid || !usedPRLineIds[xid];
	}).map(function(x){
		return {
			id: lid(x),
			productId: lid(x.Product),
			product: txt(x.Product) || "-",
			ord: num(x.Ordered_Qty),
			rec: num(x.Received_Qty),
			pend: num(x.Pending_Qty)
		};
	});

	var prByPO = {};
	PRS.forEach(function(o){
		put(prByPO, o.poId, o);
		if(o.po && o.po !== o.poId) put(prByPO, "n:" + normKey(o.po), o);
	});

	var today = new Date(); today.setHours(0,0,0,0);
	MODEL = po.map(function(p){
		var pId = lid(p), pNo = txt(p.PO_Number);
		var vendor = txt(p.Vendor_Name) || "Unknown Vendor";
		var rawLines = pick(linesByPO, pId, pNo);
		if(Array.isArray(p.PO_Line_Items)){
			p.PO_Line_Items.forEach(function(sub){
				var sid = lid(sub);
				if(sid && poLineById[sid]) rawLines.push(poLineById[sid]);
				else if(sub && typeof sub === "object" && (sub.Order_Qty !== undefined || sub.Product !== undefined)) rawLines.push(sub);
			});
			rawLines = dedupById(rawLines);
		}
		var lines = rawLines.map(function(l){
			return { productId: lid(l.Product), product: txt(l.Product) || "-", qty: num(l.Order_Qty) };
		});
		var prs = pick(prByPO, pId, pNo);
		prs.forEach(function(r){
			r.matchedPO = true;
			if(!r.vendor) r.vendor = vendor;
			if(!r.po) r.po = pNo;
		});

		var ordQty = lines.reduce(function(a,b){ return a + b.qty; }, 0);
		if(!ordQty && prs.length){
			var ordByProd = {};
			prs.forEach(function(r){
				r.lines.forEach(function(x){
					var pk = x.productId || normKey(x.product);
					ordByProd[pk] = Math.max(ordByProd[pk] || 0, x.ord);
				});
			});
			ordQty = Object.keys(ordByProd).reduce(function(a,k){ return a + ordByProd[k]; }, 0);
		}
		var recQty = prs.reduce(function(a,b){ return a + b.qty; }, 0);
		var total = num(p.Grand_Total), ratio = ordQty ? Math.min(recQty/ordQty,1) : 0;
		var status = txt(p.Status) || (ordQty>0&&recQty>=ordQty ? "Received" : recQty>0 ? "Partially Received" : "Not Received");
		if(status==="Received") ratio = 1; else if(status==="Not Received") ratio = 0;
		var exp = parseDate(p.Expected_Delivery_Date);
		return {id:pId,po:pNo,date:parseDate(p.PO_Date),vendor:vendor,status:status,exp:exp,total:total,ordQty:ordQty,recQty:recQty,
			pend:Math.max(ordQty-recQty,0),ratio:ratio,recValue:total*ratio,lines:lines,prs:prs,
			overdue:!!(exp && exp<today && status!=="Received")};
	});
	var vs = {};
	MODEL.forEach(function(m){ if(m.vendor) vs[m.vendor]=1; });
	PRS.forEach(function(r){ if(r.vendor) vs[r.vendor]=1; });
	$("fVendor").innerHTML = '<option value="">All vendors</option>' + Object.keys(vs).sort().map(function(v){return "<option>"+esc(v)+"</option>";}).join("");
}
function filtered(){
	var v=$("fVendor").value, s=$("fStatus").value;
	return MODEL.filter(function(m){
		return (!v||m.vendor===v)&&(!s||m.status===s);
	});
}

/* ---------- charts ---------- */
function applySiblingStagger(container){
	if(!container || (window.CSS && CSS.supports("animation-delay: calc(sibling-index() * 0.1s)"))) return;
	Array.prototype.forEach.call(container.children, function(el, idx){
		el.style.setProperty("--sibling-index", idx + 1);
	});
}
function countUp(el, target, fmt, delay){
	var isHtml = fmt === moneyHtml;
	var finalVal = fmt===String ? String(target) : fmt(target);
	function setOut(val){ if(isHtml) el.innerHTML = val; else el.textContent = val; }
	if(REDUCED_MOTION){ setOut(finalVal); return; }
	var t0 = null, dur = 1150, card = el.closest(".kpi");
	function start(){
		function step(t){
			if(!t0) t0=t;
			var p=Math.min((t-t0)/dur,1), e=1-Math.pow(1-p,4);
			var v = target*e;
			setOut(fmt===String ? Math.round(v) : fmt(v));
			if(p<1) requestAnimationFrame(step);
			else { setOut(finalVal); if(card) card.classList.add("kpi-done"); }
		}
		requestAnimationFrame(step);
	}
	if(delay) setTimeout(start, delay); else start();
}
function draw(id, opts){
	var el = $(id);
	if(charts[id]){ try{ charts[id].destroy(); }catch(e){} }
	opts.chart = opts.chart || {};
	opts.chart.width = "100%";
	opts.chart.fontFamily = '"Inter", "Segoe UI", Lato, Arial, sans-serif';
	opts.chart.toolbar = {show:false};
	opts.chart.animations = REDUCED_MOTION
		? {enabled:false}
		: {enabled:true,easing:"easeinout",speed:1100,animateGradually:{enabled:true,delay:130},dynamicAnimation:{enabled:true,speed:480}};
	opts.states = opts.states || {hover:{filter:{type:"lighten",value:0.08}},active:{allowMultipleDataPointsSelection:false,filter:{type:"darken",value:0.12}}};
	try{
		charts[id] = new ApexCharts(el, opts);
		var p = charts[id].render();
		if(p && p.catch) p.catch(function(e){ el.innerHTML='<div class="cerr">Chart error: '+esc(e && e.message || e)+'</div>'; });
	}catch(e){ el.innerHTML='<div class="cerr">Chart error: '+esc(e.message)+'</div>'; }
}
function groupBy(arr, keyFn, init, addFn){
	var o = {}; arr.forEach(function(x){ var k=keyFn(x); if(k==null) return; o[k]=o[k]||init(); addFn(o[k],x); }); return o;
}
function render(){
	var fv=$("fVendor").value, fs=$("fStatus").value;
	var noFilters = !fv && !fs;
	var V = filtered(), poIds = {}, poNums = {};
	V.forEach(function(m){ if(m.id) poIds[m.id]=1; if(m.po) poNums[m.po.toLowerCase()]=1; });
	var P = PRS.filter(function(r){
		if(r.matchedPO) return (r.poId && poIds[r.poId]) || (r.po && poNums[r.po.toLowerCase()]);
		return (!fv || r.vendor===fv) && !fs;
	});
	var extraPRLines = noFilters ? ORPHAN_PR_LINES : [];
	var totalVal = V.reduce(function(a,b){return a+b.total;},0), recVal = V.reduce(function(a,b){return a+b.recValue;},0);
	var ordQ = V.reduce(function(a,b){return a+b.ordQty;},0);
	var recQ = P.reduce(function(a,b){return a+b.qty;},0) + extraPRLines.reduce(function(a,b){return a+b.rec;},0);
	var unlinkedOrd = {};
	P.forEach(function(r){
		if(r.matchedPO) return;
		var scope = r.poId || r.po || r.id || r.no;
		r.lines.forEach(function(x){
			var k = scope + "::" + (x.productId || x.product.toLowerCase());
			unlinkedOrd[k] = Math.max(unlinkedOrd[k] || 0, x.ord);
		});
	});
	extraPRLines.forEach(function(x,i){ unlinkedOrd["orphan::"+i] = x.ord; });
	ordQ += Object.keys(unlinkedOrd).reduce(function(a,k){ return a + unlinkedOrd[k]; }, 0);
	var cnt = function(s){ return V.filter(function(m){return m.status===s;}).length; };
	var over = V.filter(function(m){return m.overdue;}).length;
	var lead = [], lt = 0;
	V.forEach(function(m){ var d = m.prs.map(function(r){return r.date;}).filter(Boolean).sort(function(a,b){return a-b;})[0];
		if(m.date && d){ lead.push((d-m.date)/864e5); } });
	lead.forEach(function(x){ lt+=x; });
	var vendorsInView = {}; V.forEach(function(m){ vendorsInView[m.vendor]=1; });
	var totalVendors = ($("fVendor").value ? 1 : (VENDOR_COUNT || Object.keys(vendorsInView).length));
	var K = [
		["Total Purchase Order",V.length,String,"Purchase orders",COL.pri,"🧾"],
		["Total Purchase receives",P.length,String,"Goods receipt records",COL.cyan,"📦"],
		["Total Vendors",totalVendors,String,"Registered suppliers",COL.indigo,"🏭"],
		["Total Purchase Received",cnt("Received"),String,"POs fully received",COL.ok,"📥"],
		["Total Partially Received",cnt("Partially Received"),String,"POs partly received",COL.warn,"🔄"],
		["PO value",totalVal,moneyHtml,"Grand total",COL.violet,"💰"],
		["Pending value",totalVal-recVal,moneyHtml,"Yet to receive",COL.red,"⏳"],
		["Received value",recVal,moneyHtml,"Based on PO status & qty",COL.ok,"✅"]
	];
	$("kpis").innerHTML = K.map(function(k,i){ return '<div class="kpi" style="--c:'+k[4]+';--d:'+(i*65)+'ms"><div class="ico">'+k[5]+'</div><div class="kpi-body"><small>'+k[0]+'</small><b data-v="'+k[1]+'" data-f="'+i+'">0</b><span>'+k[3]+'</span></div></div>'; }).join("");
	applySiblingStagger($("kpis"));
	applySiblingStagger(document.querySelector(".grid"));
	Array.prototype.forEach.call($("kpis").querySelectorAll("b"),function(el,idx){ countUp(el,+el.dataset.v,K[+el.dataset.f][2],idx*55); });
	// donut: PO status & Receives by warehouse
	function renderDonutLegend(legId, chartId, labels, series, colors, emptyMsg){
		var el = $(legId), tot = series.reduce(function(a,b){ return a + b; }, 0);
		el.className = "donut-legend" + (labels.length === 1 ? " is-single" : labels.length === 2 ? " is-two" : "");
		if(!labels.length || !tot){
			el.innerHTML = '<div class="donut-empty">' + esc(emptyMsg || "No data") + "</div>";
			return;
		}
		el.innerHTML = labels.map(function(lbl, idx){
			var val = series[idx] || 0, pct = +(tot ? (val / tot * 100) : 0).toFixed(1), col = colors[idx % colors.length];
			return '<button type="button" class="donut-item" data-lbl="'+esc(lbl)+'" style="--item-c:'+col+';--pill-i:'+idx+'" aria-pressed="false">'+
				'<span class="donut-item-left"><i class="donut-dot" aria-hidden="true"></i><span class="donut-label" title="'+esc(lbl)+'">'+esc(lbl)+'</span></span>'+
				'<div class="donut-item-metrics"><span class="donut-count">'+qty(val)+'</span><span class="donut-pct">'+pct+'%</span></div>'+
			'</button>';
		}).join("");
		Array.prototype.forEach.call(el.querySelectorAll(".donut-item"), function(btn){
			btn.onclick = function(){
				if(!charts[chartId]) return;
				charts[chartId].toggleSeries(btn.dataset.lbl);
				var muted = btn.classList.toggle("is-muted");
				btn.setAttribute("aria-pressed", muted ? "true" : "false");
			};
		});
	}

	var donutOpts = function(h, toCols, strokeW){ return {chart:{type:"donut",height:h,dropShadow:{enabled:true,top:4,left:0,blur:9,opacity:0.16}},stroke:{width:strokeW,colors:["#ffffff"]},legend:{show:false},dataLabels:{enabled:false},
		fill:{type:"gradient",gradient:{shade:"light",type:"vertical",shadeIntensity:0.1,gradientToColors:toCols,opacityFrom:1,opacityTo:0.96,stops:[0,100]}},
		tooltip:{y:{formatter:function(v,ctx){ var s=ctx.globals.seriesTotals.reduce(function(a,b){return a+b;},0); return qty(v) + (s ? " (" + (v/s*100).toFixed(1) + "%)" : ""); }}},
		plotOptions:{pie:{expandOnClick:true,donut:{size:"70%",labels:{show:true,name:{offsetY:-4,fontSize:"12px",fontWeight:600,color:"#5b6b88"},value:{fontSize:"26px",fontWeight:800,color:"#0f172a",offsetY:4,formatter:function(v){return qty(v);}}}}}}}; };

	var sLabels = ["Received","Partially Received","Not Received"];
	var sSeries = [cnt("Received"),cnt("Partially Received"),cnt("Not Received")];
	var sCols = ["#00c864","#ff9f0a","#ff2d46"];
	var sActiveSlices = sSeries.filter(function(x){return x>0;}).length;
	$("statusTotalBadge").textContent = qty(V.length) + " POs";
	var o1 = donutOpts(198,["#14eb82","#ffc425","#ff5e73"], sActiveSlices > 1 ? 3 : 0); o1.series=sSeries; o1.labels=sLabels; o1.colors=sCols;
	o1.noData={text:"No purchase orders"};
	o1.plotOptions.pie.donut.labels.total={show:true,label:"Total POs",color:"#5b6b88",fontWeight:600,formatter:function(w){return qty(w.globals.seriesTotals.reduce(function(a,b){return a+b;},0));}};
	draw("chStatus",o1);
	renderDonutLegend("legStatus","chStatus",sLabels,sSeries,sCols,"No purchase orders");

	var wh = groupBy(P,function(r){return r.wh;},function(){return {c:0};},function(o){o.c++;});
	var whLabels = Object.keys(wh).sort(function(a,b){return wh[b].c-wh[a].c;});
	var whSeries = whLabels.map(function(k){return wh[k].c;});
	var whBaseCols = ["#2563eb","#06b6d4","#7c3aed","#ff9f0a","#00c864","#64748b"];
	var whCols = whLabels.map(function(_,i){return whBaseCols[i % whBaseCols.length];});
	var whToCols = whLabels.map(function(_,i){var t=["#3b82f6","#22d3ee","#a78bfa","#ffc425","#14eb82","#94a3b8"]; return t[i % t.length];});
	var whActiveSlices = whSeries.filter(function(x){return x>0;}).length;
	$("whTotalBadge").textContent = qty(P.length) + " Receives";
	var o2 = donutOpts(198,whToCols, whActiveSlices > 1 ? 3 : 0); o2.series=whSeries; o2.labels=whLabels; o2.colors=whCols;
	o2.noData={text:"No receives"};
	o2.plotOptions.pie.donut.labels.total={show:true,label:"Receives",color:"#5b6b88",fontWeight:600,formatter:function(w){return qty(w.globals.seriesTotals.reduce(function(a,b){return a+b;},0));}};
	draw("chWh",o2);
	renderDonutLegend("legWh","chWh",whLabels,whSeries,whCols,"No receives");
	var pctAll = +(ordQ?recQ/ordQ*100:0).toFixed(1);
	draw("chRadial",{chart:{type:"radialBar",height:260,dropShadow:{enabled:true,top:4,left:0,blur:10,color:"#10b981",opacity:0.2}},series:[pctAll],labels:["Qty received"],
		fill:{type:"gradient",gradient:{shade:"light",type:"horizontal",gradientToColors:["#06b6d4"],stops:[0,100]}},colors:[COL.ok],stroke:{lineCap:"round"},
		plotOptions:{radialBar:{startAngle:-135,endAngle:135,hollow:{size:"64%"},track:{background:"#e8effa",strokeWidth:"92%"},
			dataLabels:{name:{offsetY:24,color:"#5b6b88",fontSize:"13px",fontWeight:600},value:{offsetY:-16,fontSize:"32px",fontWeight:800,color:"#0f172a",formatter:function(v){return v+"%";}}}}}});

	// monthly timeline (continuous dynamic range)
	var mo = {}, minD = null, maxD = null;
	function trackDate(d){ if(!d) return; if(!minD || d<minD) minD=d; if(!maxD || d>maxD) maxD=d; }
	function slot(d){ var k=d.getFullYear()*100+d.getMonth(); mo[k]=mo[k]||{po:0,pv:0,rv:0,pr:0,y:d.getFullYear(),m:d.getMonth(),short:MNAME[d.getMonth()],label:MNAME[d.getMonth()]+" "+d.getFullYear()}; return mo[k]; }
	V.forEach(function(m){ if(m.date){ trackDate(m.date); var s=slot(m.date); s.po++; s.pv+=m.total; s.rv+=m.recValue; } });
	P.forEach(function(r){ if(r.date){ trackDate(r.date); slot(r.date).pr++; } });
	var keys = [];
	if(minD && maxD){
		var sy = minD.getFullYear(), ey = maxD.getFullYear();
		var sm = sy === ey ? 0 : minD.getMonth(), em = sy === ey ? 11 : maxD.getMonth();
		var totalMonths = (ey - sy) * 12 + (em - sm) + 1;
		if(totalMonths > 0 && totalMonths <= 24){
			for(var cur = new Date(sy, sm, 1); cur <= new Date(ey, em, 1); cur.setMonth(cur.getMonth()+1)){
				var k = cur.getFullYear()*100 + cur.getMonth();
				slot(cur);
				keys.push(k);
			}
		}else{
			keys = Object.keys(mo).map(Number).sort(function(a,b){return a-b;});
		}
	}
	var multiYear = keys.length && mo[keys[0]].y !== mo[keys[keys.length-1]].y;
	var labels = keys.map(function(k){ return multiYear ? (mo[k].short + " '" + String(mo[k].y).slice(-2)) : mo[k].short; });
	$("monthRange").textContent = keys.length ? (mo[keys[0]].label + " \u2013 " + mo[keys[keys.length-1]].label) : "No dated records";

	draw("chMonthLine",{chart:{type:"area",height:300,dropShadow:{enabled:true,top:6,left:0,blur:8,color:"#6366f1",opacity:0.2}},
		stroke:{curve:"smooth",width:[3.5,3]},colors:["#6366f1","#10b981"],
		fill:{type:"gradient",gradient:{shade:"light",type:"vertical",shadeIntensity:0.4,gradientToColors:["#ec4899","#06b6d4"],opacityFrom:0.28,opacityTo:0.01,stops:[0,95]}},
		markers:{size:5,strokeWidth:2.5,strokeColors:"#ffffff",hover:{size:7,sizeOffset:2}},
		grid:{borderColor:"#e2e8f0",strokeDashArray:4,xaxis:{lines:{show:false}},yaxis:{lines:{show:true}}},
		noData:{text:"No monthly trend data"},
		series:[{name:"PO value",data:keys.map(function(k){return Math.round(mo[k].pv);})},{name:"Received value",data:keys.map(function(k){return Math.round(mo[k].rv);})}],
		xaxis:{categories:labels,axisBorder:{show:false},axisTicks:{show:false},labels:{style:{colors:"#64748b",fontSize:"11.5px",fontWeight:500}}},
		yaxis:{min:0,tickAmount:4,forceNiceScale:true,labels:{style:{colors:"#64748b",fontSize:"11.5px"},formatter:compactMoney}},
		legend:{show:false},dataLabels:{enabled:false},tooltip:{shared:true,y:{formatter:money}}});

	$("monthPills").innerHTML = keys.length ? keys.map(function(k,idx){
		var item = mo[k];
		return '<div class="month-pill" style="--pill-i:'+idx+'"><span class="mp-label">'+esc(labels[idx])+'</span><span class="mp-po" title="PO value: '+esc(money(item.pv))+'">'+compactMoneyHtml(item.pv)+'</span><span class="mp-rec" title="Received value: '+esc(money(item.rv))+'">Rec: '+compactMoneyHtml(item.rv)+'</span></div>';
	}).join("") : "";

	// Monthly PO & PR count (clear grouped columns)
	draw("chMonthCnt",{chart:{type:"bar",height:320},colors:[COL.pri,COL.cyan],
		plotOptions:{bar:{columnWidth:"62%",borderRadius:6,borderRadiusApplication:"end",dataLabels:{position:"top"}}},
		dataLabels:{enabled:keys.length<=14,offsetY:-18,style:{colors:["#334155"],fontSize:"10.5px",fontWeight:700},formatter:function(v){return v>0?v:"";}},
		stroke:{show:true,width:2,colors:["transparent"]},
		fill:{type:"gradient",gradient:{shade:"light",type:"vertical",gradientToColors:["#60a5fa","#22d3ee"],opacityFrom:1,opacityTo:0.86}},
		grid:{borderColor:"#e4ebf7",strokeDashArray:4,padding:{top:14}},
		noData:{text:"No monthly count data"},
		series:[{name:"Purchase orders",data:keys.map(function(k){return mo[k].po;})},{name:"Purchase receives",data:keys.map(function(k){return mo[k].pr;})}],
		xaxis:{categories:labels,axisBorder:{color:"#dce5f5"},labels:{style:{colors:"#5b6b88",fontSize:"11px"}}},
		yaxis:{min:0,forceNiceScale:true,labels:{style:{colors:"#5b6b88"},formatter:function(v){return Number.isInteger(v)?v:"";}}},
		legend:{position:"top",horizontalAlign:"right",markers:{radius:12}},
		tooltip:{shared:true,intersect:false,y:{formatter:function(v){return v+" records";}}}});

	// vendors
	var vd = groupBy(V,function(m){return m.vendor;},function(){return {t:0,o:0,r:0};},function(o,m){o.t+=m.total;o.o+=m.ordQty;o.r+=m.recQty;});
	var vt = Object.keys(vd).sort(function(a,b){return vd[b].t-vd[a].t;}).slice(0,10);
	draw("chVendor",{chart:{type:"bar",height:320},plotOptions:{bar:{horizontal:true,borderRadius:7,borderRadiusApplication:"end",barHeight:"58%",distributed:true}},legend:{show:false},
		colors:[COL.pri,"#3b82f6",COL.indigo,"#0ea5e9",COL.cyan],dataLabels:{enabled:true,formatter:compactMoney,style:{fontSize:"11px",fontWeight:600}},grid:{borderColor:"#e4ebf7",strokeDashArray:4},
		fill:{type:"gradient",gradient:{shade:"light",type:"horizontal",opacityFrom:1,opacityTo:.84}},
		noData:{text:"No vendor data"},
		series:[{name:"PO value",data:vt.map(function(k){return Math.round(vd[k].t);})}],xaxis:{categories:vt,labels:{style:{colors:"#5b6b88"},formatter:compactMoney}},yaxis:{labels:{style:{colors:"#334155"}}},tooltip:{y:{formatter:money}}});

	// products (Ordered from PO_Line_Items_SF / fallback PR_Line_Items_SF, Received directly from PR_Line_Items_SF.Received_Qty)
	var pd = {}, poProdHasOrder = {};
	function prodKey(id, name){ return id ? ("id:" + id) : ("n:" + String(name||"-").replace(/\s+/g," ").trim().toLowerCase()); }
	function ensureProd(id, name){
		var k = prodKey(id, name);
		if(!pd[k]) pd[k] = { label: name || "-", o: 0, r: 0 };
		else if(pd[k].label === "-" && name) pd[k].label = name;
		return pd[k];
	}
	V.forEach(function(m){
		m.lines.forEach(function(l){
			var k = prodKey(l.productId, l.product);
			var entry = ensureProd(l.productId, l.product);
			entry.o += l.qty;
			if(l.qty > 0) poProdHasOrder[(m.id || m.po) + "::" + k] = 1;
		});
	});
	var extraPrOrdByPoProd = {};
	P.forEach(function(r){
		var poScope = r.poId || r.po || r.id || r.no;
		r.lines.forEach(function(x){
			var k = prodKey(x.productId, x.product);
			var entry = ensureProd(x.productId, x.product);
			entry.r += x.rec;
			if(!poProdHasOrder[poScope + "::" + k] && x.ord > 0){
				var sk = poScope + "::" + k;
				if(!extraPrOrdByPoProd[sk] || x.ord > extraPrOrdByPoProd[sk].ord){
					extraPrOrdByPoProd[sk] = { k: k, entry: entry, ord: x.ord };
				}
			}
		});
	});
	Object.keys(extraPrOrdByPoProd).forEach(function(sk){
		extraPrOrdByPoProd[sk].entry.o += extraPrOrdByPoProd[sk].ord;
	});
	extraPRLines.forEach(function(x){
		var entry = ensureProd(x.productId, x.product);
		entry.r += x.rec;
		entry.o += x.ord;
	});
	var pAll = Object.keys(pd).sort(function(a,b){ return Math.max(pd[b].o, pd[b].r) - Math.max(pd[a].o, pd[a].r); });
	var pt = pAll.slice(0,12);
	var pTotO = pAll.reduce(function(a,k){return a+pd[k].o;},0), pTotR = pAll.reduce(function(a,k){return a+pd[k].r;},0), pTotP = Math.max(pTotO-pTotR,0);
	$("prodSummary").innerHTML =
		'<span class="prod-chip">Products <b>'+pAll.length+'</b></span>'+
		'<span class="prod-chip">Ordered <b>'+qty(pTotO)+'</b></span>'+
		'<span class="prod-chip ok">Received <b>'+qty(pTotR)+'</b></span>'+
		'<span class="prod-chip warn">Pending <b>'+qty(pTotP)+'</b></span>';

	draw("chProd",{chart:{type:"bar",height:310},plotOptions:{bar:{borderRadius:6,borderRadiusApplication:"end",columnWidth:"58%"}},
		grid:{borderColor:"#e4ebf7",strokeDashArray:4},colors:[COL.indigo,COL.ok,COL.warn],dataLabels:{enabled:false},
		legend:{position:"top",horizontalAlign:"right",markers:{radius:12}},
		fill:{type:"gradient",gradient:{shade:"light",type:"vertical",opacityFrom:1,opacityTo:0.86}},
		noData:{text:"No product line items"},
		series:[{name:"Ordered",data:pt.map(function(k){return Math.round(pd[k].o*1000)/1000;})},{name:"Received",data:pt.map(function(k){return Math.round(pd[k].r*1000)/1000;})},
			{name:"Pending",data:pt.map(function(k){return Math.round(Math.max(pd[k].o-pd[k].r,0)*1000)/1000;})}],
		xaxis:{categories:pt.map(function(k){return pd[k].label;}),labels:{style:{colors:"#5b6b88",fontSize:"11px"}}},
		yaxis:{labels:{style:{colors:"#5b6b88"},formatter:qty}},
		tooltip:{shared:true,intersect:false,y:{formatter:qty}}});

	// tables: show recent 8 records in card, keep full lists for View All popup
	ALL_OVER = V.filter(function(m){return m.status!=="Received";}).sort(function(a,b){
		var da = a.date ? a.date.getTime() : 0, db = b.date ? b.date.getTime() : 0;
		if(db !== da) return db - da;
		return (a.exp ? a.exp.getTime() : 1e15) - (b.exp ? b.exp.getTime() : 1e15);
	});
	$("cntOver").textContent = ALL_OVER.length;
	var ov = ALL_OVER.slice(0,8);
	$("tOver").tBodies[0].innerHTML = ov.length ? renderOverRows(ov) : '<tr><td colspan="5">Nothing pending</td></tr>';

	ALL_PR = P.slice().sort(function(a,b){return (b.date?b.date.getTime():0)-(a.date?a.date.getTime():0);});
	$("cntPR").textContent = ALL_PR.length;
	var rp = ALL_PR.slice(0,8);
	$("tPR").tBodies[0].innerHTML = rp.length ? renderPRRows(rp) : '<tr><td colspan="5">No receives</td></tr>';
}

function renderOverRows(list){
	return list.map(function(m,idx){
		return '<tr style="--row-i:'+idx+'"><td>'+esc(m.po)+"</td><td>"+esc(m.vendor)+'</td><td class="'+(m.overdue?"over":"")+'">'+fmtDate(m.exp)+"</td><td>"+qty(m.pend)+"</td><td>"+badge(m.status)+"</td></tr>";
	}).join("");
}
function renderPRRows(list){
	return list.map(function(r,idx){
		return '<tr style="--row-i:'+idx+'"><td>'+esc(r.no)+"</td><td>"+esc(r.po)+"</td><td>"+esc(r.vendor)+"</td><td>"+fmtDate(r.date)+"</td><td>"+qty(r.qty)+"</td></tr>";
	}).join("");
}

/* ---------- View All modal dialog (with top-layer & light-dismiss fallbacks) ---------- */
var supportsDisplayTransition;
function canTransitionDisplay(){
	if(supportsDisplayTransition !== undefined) return supportsDisplayTransition;
	if(!window.CSS || !CSS.supports || !CSS.supports("transition-behavior","allow-discrete") || !document.body) return false;
	var probe = document.createElement("div");
	probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
	document.body.appendChild(probe);
	getComputedStyle(probe).display;
	probe.style.display = "none";
	supportsDisplayTransition = getComputedStyle(probe).display === "block";
	probe.remove();
	return supportsDisplayTransition;
}
function supportsTopLayerExit(){
	return window.CSS && CSS.supports && CSS.supports("overlay","auto") && canTransitionDisplay();
}
function closeTopLayer(dlg){
	if(!dlg || !dlg.open) return;
	if(!supportsTopLayerExit()){
		dlg.setAttribute("data-closing","");
		var anims = dlg.getAnimations ? dlg.getAnimations({subtree:true}) : [];
		var finish = function(){
			if(!dlg.hasAttribute("data-closing")) return;
			dlg.removeAttribute("data-closing");
			dlg.close();
		};
		if(anims.length > 0){
			Promise.race([Promise.allSettled(anims.map(function(a){return a.finished;})), new Promise(function(r){setTimeout(r,400);})]).then(finish);
			return;
		}
		finish();
		return;
	}
	dlg.close();
}
function openListModal(type){
	var dlg = $("listModal"), wrap = $("modalTableWrap");
	if(type === "over"){
		$("modalTitle").textContent = "All Overdue / Pending POs";
		$("modalSub").textContent = "Showing all pending & overdue purchase orders matching active filters";
		$("modalCount").textContent = ALL_OVER.length + " records";
		wrap.innerHTML = '<table><thead><tr><th>PO</th><th>Vendor</th><th>Expected</th><th>Pending qty</th><th>Status</th></tr></thead><tbody>'+
			(ALL_OVER.length ? renderOverRows(ALL_OVER) : '<tr><td colspan="5">Nothing pending</td></tr>') + "</tbody></table>";
	}else{
		$("modalTitle").textContent = "All Purchase Receives";
		$("modalSub").textContent = "Showing all goods receipt records matching active filters";
		$("modalCount").textContent = ALL_PR.length + " records";
		wrap.innerHTML = '<table><thead><tr><th>Receive</th><th>PO</th><th>Vendor</th><th>Date</th><th>Qty</th></tr></thead><tbody>'+
			(ALL_PR.length ? renderPRRows(ALL_PR) : '<tr><td colspan="5">No receives</td></tr>') + "</tbody></table>";
	}
	dlg.removeAttribute("data-closing");
	dlg.showModal();
}

(function initModal(){
	var dlg = $("listModal");
	$("vAllOver").onclick = function(){ openListModal("over"); };
	$("vAllPR").onclick = function(){ openListModal("pr"); };
	$("modalClose").onclick = function(){ closeTopLayer(dlg); };
	dlg.addEventListener("cancel", function(e){
		if(!supportsTopLayerExit()){ e.preventDefault(); closeTopLayer(dlg); }
	});
	if(!("closedBy" in HTMLDialogElement.prototype)){
		var outside = function(e){
			var r = dlg.getBoundingClientRect();
			return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
		};
		var pressedOutside = false;
		dlg.addEventListener("pointerdown", function(e){ pressedOutside = outside(e); });
		dlg.addEventListener("pointerup", function(e){ if(pressedOutside && outside(e)) closeTopLayer(dlg); });
	}
})();

["fVendor","fStatus"].forEach(function(i){ $(i).addEventListener("change",render); });
$("bReset").onclick = function(){ ["fVendor","fStatus"].forEach(function(i){$(i).value="";}); render(); };
$("bRefresh").onclick = load;
load();
