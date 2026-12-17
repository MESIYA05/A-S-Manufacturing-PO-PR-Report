
function formatCurrency(n){
	return "₹" + Number(n || 0).toLocaleString("en-IN",{maximumFractionDigits:2});
}
function statusBadge(status){
	if(status === "Received") return '<span class="badge badge-received">Received</span>';
	if(status === "Partially Received") return '<span class="badge badge-partial">Partially Received</span>';
	return '<span class="badge badge-notreceived">Not Received</span>';
}
function parseDate(str){
	// Creator dates usually come as "dd-MMM-yyyy" per this app's date format
	if(!str) return null;
	var parts = str.split("-");
	if(parts.length !== 3) return new Date(str);
	var months = {Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};
	return new Date(parseInt(parts[2],10), months[parts[1]], parseInt(parts[0],10));
}
function monthKey(d){
	var months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
	return months[d.getMonth()] + "-" + d.getFullYear();
}
function vendorLabel(v){
	// Vendor_Name / Vendor lookup fields resolve to the display string configured in the form (prefix+first+last+suffix)
	if(!v) return "Unknown Vendor";
	if(typeof v === "string") return v.trim() || "Unknown Vendor";
	if(typeof v === "object" && v.display_value) return v.display_value;
	return String(v).trim() || "Unknown Vendor";
}

async function fetchAllRecords(reportName, maxRecords){
	var allRecords = [];
	var cursor = null;
	do{
		var config = {
			report_name: reportName,
			max_records: maxRecords || 200,
			field_config: "all"
		};
		if(cursor){ config.record_cursor = cursor; }
		var resp = await ZOHO.CREATOR.DATA.getAllRecords(config);
		if(resp && resp.data){
			allRecords = allRecords.concat(resp.data);
		}
		cursor = (resp && resp.record_cursor) ? resp.record_cursor : null;
	}while(cursor);
	return allRecords;
}

ZOHO.CREATOR.init().then(function(){
	Promise.all([
		fetchAllRecords("All_Purchase_Orders", 500),
		fetchAllRecords("Purchase_Receive_Report", 500),
		fetchAllRecords("PR_Line_Items_SF_Report", 1000)
	]).then(function(results){
		renderDashboard(results[0], results[1], results[2]);
	}).catch(function(err){
		document.getElementById("loading").innerText = "Failed to load live data: " + err;
	});
}).catch(function(err){
	document.getElementById("loading").innerText = "Widget init failed: " + err;
});

function renderDashboard(poRecords, prRecords, prLineRecords){
	document.getElementById("loading").style.display = "none";
	document.getElementById("dashboard").style.display = "grid";

	// ---------- 1. Headline KPIs ----------
	var totalPOs = poRecords.length;
	var totalPOValue = 0;
	poRecords.forEach(function(r){ totalPOValue += parseFloat(r.Grand_Total || 0); });

	var totalPRs = prRecords.length;

	document.getElementById("kpi-total-pos").innerText = totalPOs;
	document.getElementById("kpi-total-po-value").innerText = formatCurrency(totalPOValue);
	document.getElementById("kpi-total-prs").innerText = totalPRs;

	// ---------- 2. PO Status breakdown ----------
	var statusCounts = {"Not Received":0,"Partially Received":0,"Received":0};
	poRecords.forEach(function(r){
		var st = r.Status || "Not Received";
		if(statusCounts.hasOwnProperty(st)){ statusCounts[st]++; }
	});

	new Chart(document.getElementById("chart-po-status"), {
		type: "doughnut",
		data: {
			labels: Object.keys(statusCounts),
			datasets: [{ data: Object.values(statusCounts), backgroundColor: ["#e84c3d","#f1c40f","#1bbc9b"] }]
		},
		options: { plugins:{legend:{position:"bottom"}} }
	});

	// ---------- 3. Vendor-wise PO value ----------
	var vendorPOTotals = {};
	poRecords.forEach(function(r){
		var vname = vendorLabel(r.Vendor_Name);
		vendorPOTotals[vname] = (vendorPOTotals[vname] || 0) + parseFloat(r.Grand_Total || 0);
	});
	var topVendorsPO = Object.entries(vendorPOTotals).sort(function(a,b){return b[1]-a[1];}).slice(0,5);

	new Chart(document.getElementById("chart-vendor-po"), {
		type: "bar",
		data: {
			labels: topVendorsPO.map(function(v){return v[0];}),
			datasets: [{ label:"PO Value", data: topVendorsPO.map(function(v){return v[1];}), backgroundColor:"#2f78d0" }]
		},
		options: { indexAxis:"y", plugins:{legend:{display:false}} }
	});

	// ---------- 4. Vendor-wise PR count ----------
	var vendorPRCounts = {};
	prRecords.forEach(function(r){
		var vname = vendorLabel(r.Vendor);
		vendorPRCounts[vname] = (vendorPRCounts[vname] || 0) + 1;
	});
	var topVendorsPR = Object.entries(vendorPRCounts).sort(function(a,b){return b[1]-a[1];}).slice(0,5);

	new Chart(document.getElementById("chart-vendor-pr"), {
		type: "bar",
		data: {
			labels: topVendorsPR.map(function(v){return v[0];}),
			datasets: [{ label:"PR Count", data: topVendorsPR.map(function(v){return v[1];}), backgroundColor:"#765f89" }]
		},
		options: { indexAxis:"y", plugins:{legend:{display:false}} }
	});

	// ---------- 5. Monthly PO value trend ----------
	var monthlyPO = {};
	poRecords.forEach(function(r){
		var d = parseDate(r.PO_Date);
		if(d){
			var key = monthKey(d);
			monthlyPO[key] = (monthlyPO[key] || 0) + parseFloat(r.Grand_Total || 0);
		}
	});

	new Chart(document.getElementById("chart-monthly-po"), {
		type: "line",
		data: {
			labels: Object.keys(monthlyPO),
			datasets: [{ label:"PO Value", data: Object.values(monthlyPO), borderColor:"#2f78d0", backgroundColor:"rgba(47,120,208,0.15)", fill:true, tension:0.3 }]
		}
	});

	// ---------- 6. Monthly PR count trend ----------
	var monthlyPR = {};
	prRecords.forEach(function(r){
		var d = parseDate(r.Receive_Date);
		if(d){
			var key = monthKey(d);
			monthlyPR[key] = (monthlyPR[key] || 0) + 1;
		}
	});

	new Chart(document.getElementById("chart-monthly-pr"), {
		type: "line",
		data: {
			labels: Object.keys(monthlyPR),
			datasets: [{ label:"PR Count", data: Object.values(monthlyPR), borderColor:"#765f89", backgroundColor:"rgba(118,95,137,0.15)", fill:true, tension:0.3 }]
		}
	});

	// ---------- 7. PR Fulfillment (Ordered vs Received vs Pending) ----------
	var totalOrdered = 0, totalReceived = 0, totalPending = 0;
	prLineRecords.forEach(function(l){
		totalOrdered += parseFloat(l.Ordered_Qty || 0);
		totalReceived += parseFloat(l.Received_Qty || 0);
		totalPending += parseFloat(l.Pending_Qty || 0);
	});

	new Chart(document.getElementById("chart-fulfillment"), {
		type: "bar",
		data: {
			labels: ["Ordered","Received","Pending"],
			datasets: [{ label:"Quantity", data: [totalOrdered,totalReceived,totalPending], backgroundColor:["#2f78d0","#1bbc9b","#e84c3d"] }]
		},
		options: { plugins:{legend:{display:false}} }
	});

	// ---------- 8. Avg lead time (PO Date -> Receive Date) ----------
	var poDateById = {};
	poRecords.forEach(function(r){ poDateById[r.PO_Number] = parseDate(r.PO_Date); });

	var totalLeadDays = 0, leadCount = 0;
	prRecords.forEach(function(r){
		var poNo = (typeof r.Purchase_Order_No === "object" && r.Purchase_Order_No) ? r.Purchase_Order_No.display_value : r.Purchase_Order_No;
		var poDate = poDateById[poNo];
		var recDate = parseDate(r.Receive_Date);
		if(poDate && recDate){
			var diffDays = Math.round(Math.abs(recDate - poDate) / (1000*60*60*24));
			totalLeadDays += diffDays;
			leadCount++;
		}
	});
	var avgLead = leadCount > 0 ? (totalLeadDays / leadCount) : 0;
	document.getElementById("kpi-lead-time").innerText = Math.round(avgLead*10)/10 + " days";

	// ---------- 9. Overdue POs ----------
	var today = new Date();
	today.setHours(0,0,0,0);
	var overdueList = [];
	poRecords.forEach(function(r){
		var expDate = parseDate(r.Expected_Delivery_Date);
		if(expDate && r.Status !== "Received" && expDate < today){
			overdueList.push(r);
		}
	});
	document.getElementById("kpi-overdue-count").innerText = overdueList.length;

	overdueList.sort(function(a,b){ return parseDate(a.Expected_Delivery_Date) - parseDate(b.Expected_Delivery_Date); });
	var overdueBody = document.querySelector("#table-overdue tbody");
	overdueList.forEach(function(r){
		var tr = document.createElement("tr");
		tr.innerHTML = "<td>" + (r.PO_Number||"") + "</td><td>" + vendorLabel(r.Vendor_Name) + "</td><td>" + (r.Expected_Delivery_Date||"") + "</td><td>" + statusBadge(r.Status) + "</td><td>" + formatCurrency(r.Grand_Total) + "</td>";
		overdueBody.appendChild(tr);
	});

	// ---------- 10. Recent POs (latest 10 by PO_Date) ----------
	var sortedPOs = poRecords.slice().sort(function(a,b){
		var da = parseDate(a.PO_Date), db = parseDate(b.PO_Date);
		return (db?db.getTime():0) - (da?da.getTime():0);
	}).slice(0,10);

	var recentBody = document.querySelector("#table-recent tbody");
	sortedPOs.forEach(function(r){
		var tr = document.createElement("tr");
		tr.innerHTML = "<td>" + (r.PO_Number||"") + "</td><td>" + vendorLabel(r.Vendor_Name) + "</td><td>" + (r.PO_Date||"") + "</td><td>" + statusBadge(r.Status) + "</td><td>" + formatCurrency(r.Grand_Total) + "</td>";
		recentBody.appendChild(tr);
	});
}
