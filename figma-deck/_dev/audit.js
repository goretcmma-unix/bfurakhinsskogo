// Dev-only audit for figma-deck/index.html.
// Injects nothing into the deliverable: it is copied into a temp copy of the deck
// (see README → Проверка вёрстки) and runs only when the URL contains ?audit=1.
(function(){
  if (location.search.indexOf("audit") === -1) return;
  var out = {page: {w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight}, frames:[], clipped:[], contentOverflow:[], outside:[], smallTargets:[], overlaps:[], boxOverlaps:[], blocks:[]};
  document.querySelectorAll("[data-frame]").forEach(function(frame){
    var fr = frame.getBoundingClientRect();
    out.frames.push({name: frame.getAttribute("data-frame"), w: Math.round(fr.width), h: Math.round(fr.height), scrollW: frame.scrollWidth, scrollH: frame.scrollHeight, clientW: frame.clientWidth, clientH: frame.clientHeight});
    frame.querySelectorAll("*").forEach(function(el){
      var s = getComputedStyle(el);
      if (el === frame) return;
      var r = el.getBoundingClientRect();
      if (r.width > 2 && r.height > 2 && (r.left < fr.left - 1 || r.right > fr.right + 1 || r.top < fr.top - 1 || r.bottom > fr.bottom + 1)) {
        if (out.outside.length < 40) out.outside.push({frame: frame.getAttribute("data-frame"), cls: el.className && el.className.baseVal !== undefined ? el.className.baseVal : (el.className || el.tagName), l: Math.round(r.left - fr.left), t: Math.round(r.top - fr.top), r: Math.round(r.right - fr.right), b: Math.round(r.bottom - fr.bottom)});
      }
      if ((s.overflow === "hidden" || s.overflow === "clip") && el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 0) {
        if (out.clipped.length < 60) out.clipped.push({frame: frame.getAttribute("data-frame"), cls: (el.className || el.tagName).toString().slice(0,60), text: (el.textContent || "").trim().slice(0,60), need: el.scrollHeight, have: el.clientHeight});
      }
      if (el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 0 && s.overflow === "visible") {
        if (out.contentOverflow.length < 60) out.contentOverflow.push({frame: frame.getAttribute("data-frame"), cls: (el.className || el.tagName).toString().slice(0,50), text: (el.textContent || "").trim().slice(0,50), need: el.scrollHeight, have: el.clientHeight});
      }
      if ((el.tagName === "A" || el.tagName === "BUTTON" || s.cursor === "pointer") && (r.width < 40 || r.height < 40) && r.width > 0) {
        if (out.smallTargets.length < 30) out.smallTargets.push({frame: frame.getAttribute("data-frame"), tag: el.tagName, w: Math.round(r.width), h: Math.round(r.height), text: (el.textContent||"").trim().slice(0,30)});
      }
    });
  });
  document.querySelectorAll("[data-frame]").forEach(function(frame){
    var leaves = [];
    frame.querySelectorAll("*").forEach(function(el){
      if (!el.textContent.trim()) return;
      var hasTextChild = false;
      for (var i = 0; i < el.children.length; i++) { if (el.children[i].textContent.trim()) { hasTextChild = true; break; } }
      if (hasTextChild) return;
      var r = el.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) leaves.push({el: el, r: r});
    });
    for (var i = 0; i < leaves.length; i++) {
      for (var j = i + 1; j < leaves.length; j++) {
        var a = leaves[i].r, b = leaves[j].r;
        var ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        var oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 3 && oy > 3) {
          var area = ox * oy;
          if (area > 0.25 * Math.min(a.width * a.height, b.width * b.height)) {
            if (out.overlaps.length < 40) out.overlaps.push({
              frame: frame.getAttribute("data-frame"),
              a: (leaves[i].el.className || leaves[i].el.tagName).toString().slice(0, 40) + " | " + leaves[i].el.textContent.trim().slice(0, 38),
              b: (leaves[j].el.className || leaves[j].el.tagName).toString().slice(0, 40) + " | " + leaves[j].el.textContent.trim().slice(0, 38)
            });
          }
        }
      }
    }
  });
  document.querySelectorAll("[data-frame]").forEach(function(frame){
    var fr = frame.getBoundingClientRect();
    var sel = ".window,.app,.app-main,.app-side,.app-top,.panel,.chart,.chart-axis,.kpi-row,.card,.metrics,.edge,.swatches,.cols-grid,.rows,.row-item,.phone,.phone-screen,.phone-kpi,.phone-card,.phone-tabs,.cover-right,.cover-left,.slide-body,.slide-foot,.grid-12,.mframe-body,.mcard,.mframe-tabs";
    frame.querySelectorAll(sel).forEach(function(el){
      var r = el.getBoundingClientRect();
      out.blocks.push({frame: frame.getAttribute("data-frame"), cls: (el.className || el.tagName).toString().slice(0,44), x: Math.round(r.left - fr.left), y: Math.round(r.top - fr.top), w: Math.round(r.width), h: Math.round(r.height)});
    });
  });
  document.querySelectorAll("[data-frame]").forEach(function(frame){
    var boxSel = ".grid-12,.metrics,.card,.window,.edge,.panel,.phone,.mcard,.slide-body,.slide-foot,.row,.stack,.steps,.chart,.rows,.cover-left,.cover-right";
    var boxes = [];
    frame.querySelectorAll(boxSel).forEach(function(el){
      var r = el.getBoundingClientRect();
      if (r.width > 8 && r.height > 8) boxes.push({el: el, r: r});
    });
    for (var i = 0; i < boxes.length; i++) {
      for (var j = i + 1; j < boxes.length; j++) {
        var A = boxes[i], B = boxes[j];
        if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
        var ox = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left);
        var oy = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
        if (ox > 1 && oy > 1) {
          var area = ox * oy;
          if (area > 0.05 * Math.min(A.r.width * A.r.height, B.r.width * B.r.height) && area > 100) {
            if (out.boxOverlaps.length < 40) out.boxOverlaps.push({
              frame: frame.getAttribute("data-frame"),
              a: (A.el.className || A.el.tagName).toString().slice(0, 36),
              b: (B.el.className || B.el.tagName).toString().slice(0, 36),
              area: Math.round(area), oy: Math.round(oy)
            });
          }
        }
      }
    }
  });
  var pre = document.createElement("pre");
  pre.id = "__audit";  pre.style.cssText = "position:fixed;left:-99999px;top:0";
  pre.textContent = JSON.stringify(out);
  document.documentElement.appendChild(pre);
})();
