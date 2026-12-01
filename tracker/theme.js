// COLOUR OPTIONS (v66). One palette object drives everything:
//   - every key becomes a CSS variable (--acc, --cell, ...) that styles.css reads
//   - app.js reads the same object as TC for colours it writes itself (charts, SVG)
// The choice is stored in its own localStorage key so it is applied before first paint.
// ?theme=<id> in the address previews a theme without saving it (per-gym demo links).
// Changing theme reloads the page: app.js builds colour strings once at load.
(function(){
  var YELLOW = { acc:"#F6CE45", accRgb:"246,206,69", acc2:"#FFE27A", acc2Rgb:"255,226,122", acc3:"#C5EEF2", acc3Rgb:"197,238,242", accDeep:"#E3B92F", accPale:"#FFF3C4",
    tile:"linear-gradient(150deg,#FFE27A 0%,#F6CE45 55%,#E3B92F 100%)", tileEdge:"#B8901A", art:"linear-gradient(160deg,#101a6b,#1b2aa8)", art1:"#101a6b", art2:"#1b2aa8" };
  var THEMES = {
    cobalt: Object.assign({ name:"Cobalt", swatch:["#4257F2","#F6CE45","#FFFFFF"], bg:"#4257F2", cell:"#566AF5", cell2:"#6D7EF8", cell3:"#8090FA", sep:"rgba(255,255,255,.24)", nav:"rgba(58,78,226,.97)",
      txt2:"#D5DBFF", txt3:"#AEB8FB", txtHi:"#FFFFFF", accInk:"#2233C9", onAcc:"#1B2AA8", fig:"#2A3BD0", figO:"#2233C9", figB:"#2E40DA", figLine:"#1B2AA8" }, YELLOW),
    blocks: Object.assign({ name:"Blue blocks", swatch:["#000000","#3347F0","#F6CE45"], bg:"#000000", cell:"#3347F0", cell2:"#2233C9", cell3:"#4A5DFF", sep:"rgba(255,255,255,.22)", nav:"rgba(0,0,0,.96)",
      txt2:"#D5DBFF", txt3:"#9AA6F5", txtHi:"#FFFFFF", accInk:"#1B2AA8", onAcc:"#1B2AA8", fig:"#2A3BD0", figO:"#1B2AA8", figB:"#2233C9", figLine:"#101a6b" }, YELLOW),
    tomato: { name:"Tomato", swatch:["#000000","#E2332A","#C5EEF2"], bg:"#000000", cell:"#E2332A", cell2:"#C2261D", cell3:"#EE5A52", sep:"rgba(255,255,255,.24)", nav:"rgba(0,0,0,.96)",
      txt2:"#FFD9D6", txt3:"#F2A29D", txtHi:"#FFFFFF", acc:"#C5EEF2", accRgb:"197,238,242", acc2:"#E6FBFD", acc2Rgb:"230,251,253", acc3:"#FFFFFF", acc3Rgb:"255,255,255", accDeep:"#9FD3D9", accPale:"#E6FBFD",
      accInk:"#8E1B14", onAcc:"#8E1B14", fig:"#A8211A", figO:"#8E1B14", figB:"#B3271E", figLine:"#6d130e",
      tile:"linear-gradient(150deg,#E6FBFD 0%,#C5EEF2 55%,#A5DBE1 100%)", tileEdge:"#7fb9c0", art:"linear-gradient(160deg,#8E1B14,#C3271E)", art1:"#8E1B14", art2:"#C3271E" },
    night: { name:"Night violet", swatch:["#000000","#1c1c1e","#7c6cff"], bg:"#000000", cell:"#1c1c1e", cell2:"#2c2c2e", cell3:"#3a3a3c", sep:"rgba(84,84,88,.55)", nav:"rgba(18,18,20,.96)",
      txt2:"#98989f", txt3:"#636366", txtHi:"#e5e5ea", acc:"#7c6cff", accRgb:"124,108,255", acc2:"#9b8cff", acc2Rgb:"155,140,255", acc3:"#b3a9ff", acc3Rgb:"179,169,255", accDeep:"#4a3fc4", accPale:"#e9e6ff",
      accInk:"#1b1836", onAcc:"#ffffff", fig:"#5b6170", figO:"#30333c", figB:"#3a3d47", figLine:"#1b1d23",
      tile:"linear-gradient(150deg,#3a3a41 0%,#26262b 55%,#1d1d21 100%)", tileEdge:"#0d0d10", art:"linear-gradient(160deg,#fff 35%,#b9b0ff 100%)", art1:"#7c6cff", art2:"#b3a9ff" }
  };
  var DEFAULT = "cobalt", KEY = "bermo.theme";
  var q = (location.search.match(/[?&]theme=([a-z]+)/) || [])[1], saved = null;
  try{ saved = localStorage.getItem(KEY); }catch(e){}
  var id = THEMES[q] ? q : THEMES[saved] ? saved : DEFAULT, T = THEMES[id];
  var css = { accRgb:"acc-rgb", acc2Rgb:"acc2-rgb", acc3Rgb:"acc3-rgb", cell2:"cell-2", cell3:"cell-3", txt2:"txt-2", txt3:"txt-3", txtHi:"txt-hi", acc2:"acc-2", acc3:"acc-3", accDeep:"acc-deep", accPale:"acc-pale", accInk:"acc-ink", onAcc:"on-acc", figO:"fig-o", figB:"fig-b", figLine:"fig-line", tileEdge:"tile-edge" };
  var root = document.documentElement;
  Object.keys(T).forEach(function(k){ if(typeof T[k] === "string" && k !== "name") root.style.setProperty("--" + (css[k] || k), T[k]); });
  root.setAttribute("data-theme", id);
  var m = document.querySelector('meta[name="theme-color"]'); if(m) m.setAttribute("content", T.bg);
  window.BERMO_TC = T; window.BERMO_THEME = id;
  document.addEventListener("DOMContentLoaded", function(){
    var g = document.getElementById("artGrad"); if(g){ var st = g.querySelectorAll("stop"); if(st[0]) st[0].setAttribute("stop-color", T.art1); if(st[1]) st[1].setAttribute("stop-color", T.art2); }
    var box = document.getElementById("themeOptions"); if(!box) return;
    box.innerHTML = Object.keys(THEMES).map(function(k){ var t = THEMES[k];
      return '<button type="button" class="th-opt' + (k === id ? " on" : "") + '" data-theme-id="' + k + '"><span class="th-sw">' + t.swatch.map(function(c){ return '<i style="background:' + c + '"></i>'; }).join("") + '</span><b>' + t.name + '</b></button>'; }).join("");
    box.addEventListener("click", function(e){ var b = e.target.closest("[data-theme-id]"); if(!b || b.getAttribute("data-theme-id") === id) return;
      try{ localStorage.setItem(KEY, b.getAttribute("data-theme-id")); }catch(x){}
      location.replace(location.pathname + location.search.replace(/([?&])theme=[a-z]+&?/, "$1").replace(/[?&]$/, "") + location.hash); });
  });
})();
