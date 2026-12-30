/* Electronics chapter 02: the connection diagram.

   The words are in the page (the part cards in .cir-ladder and the hidden list .cir-labels); the geometry, the kinds
   of the lines and what lights for which part are in circuit-data.js. This script draws the wide drawing, draws the
   spines of the phone's ladder of cards, and lights a part's power route and signal routes when it is chosen.

   Without this script the page shows the part cards open, as a plain list, and the table. */
(() => {
  "use strict";
  const data = window.r6Circuit, root = document.getElementById("circuit");
  if (!data || !root) return;
  const NS = "http://www.w3.org/2000/svg";
  const el = (name, attrs, text) => { const e = document.createElementNS(NS,name); for (const k in attrs) e.setAttribute(k,attrs[k]); if (text!=null) e.textContent = text; return e; };
  const wideBox = root.querySelector(".cir-wide"), ladder = root.querySelector(".cir-ladder"), out = root.querySelector(".cir-readout");
  const band = root.closest(".connection-band") || root.parentElement;
  const zh = /^zh/i.test(document.documentElement.lang);
  const MIN_SCALE = .84, COMPACT = .92;          // under MIN_SCALE the ladder shows; under COMPACT the detail labels leave the drawing

  // ---- the words, from the page ----
  const rows = {}, words = {}, labelText = {};
  for (const row of root.querySelectorAll(".cir-row")) {
    const head = row.querySelector(".cir-head"), more = row.querySelector(".cir-more"), told = more.querySelectorAll("p:not(.cir-go)"), kinds = more.querySelectorAll("h3");
    rows[row.dataset.part] = row;
    words[row.dataset.part] = {name:head.querySelector("strong").textContent, lines:[...head.querySelectorAll("small span")].map(s => s.textContent),
      power:told[0].textContent, signal:told[1].textContent, powerWord:kinds[0].textContent, signalWord:kinds[1].textContent, link:more.querySelector(".cir-go a")};
  }
  for (const item of root.querySelectorAll(".cir-labels [data-l]")) labelText[item.dataset.l] = item.textContent;
  const idle = out.innerHTML;

  // ---- the wide drawing ----
  const [W,H] = data.size;
  const svg = el("svg",{class:"cir-svg", viewBox:`0 0 ${W} ${H}`, focusable:"false"});
  const arrowDefs = id => { const defs = el("defs"), marker = el("marker",{id, viewBox:"0 0 8 8", refX:7, refY:4, markerWidth:7, markerHeight:7, orient:"auto-start-reverse"});
    marker.append(el("path",{class:"cir-arrow", d:"M0,0 L8,4 L0,8 z"})); defs.append(marker); return defs; };
  svg.append(arrowDefs("cir-arrow"));
  const wires = {}, nodes = {};
  function drawWire(target, id, kind, extra) {
    const attrs = {class:"cir-w "+kind, "data-w":id, ...extra};
    const line = el("path",attrs), flow = kind==="unknown" ? null : el("path",{class:"cir-flow "+kind, "data-w":id});
    target.append(line); if (flow) target.append(flow);
    return {line, flow};
  }
  for (const [id,w] of Object.entries(data.wires)) {
    const arrow = w.kind==="signal" ? (w.arrow || (w.both ? "both" : "end")) : "none", extra = {};
    if (arrow==="end" || arrow==="both") extra["marker-end"] = "url(#cir-arrow)";
    if (arrow==="start" || arrow==="both") extra["marker-start"] = "url(#cir-arrow)";
    const made = drawWire(svg,id,w.kind,extra);
    if (made.flow && w.both) made.flow.classList.add("both");
    made.ring = w.ring ? svg.appendChild(el("circle",{class:"cir-ring", r:4, cx:w.ring[0], cy:w.ring[1], "data-w":id})) : null;
    made.labels = (w.labels || []).map(([slot,x,y,anchor,level,stack]) => {
      const cls = "cir-lab "+(w.kind==="power" ? "p" : w.kind==="unknown" ? "u" : "s")+(level===2 ? " lv2" : ""), text = labelText[slot] || "";
      const make = () => svg.appendChild(el("text",{class:cls, "text-anchor":anchor, "data-w":id}));
      return {x, y, text, node:make(), limit:stack, second:stack && text.includes(" ") ? make() : null};
    });
    wires[id] = made;
  }
  for (const [kind,x,y,of] of data.junctions) svg.append(el("circle",{class:"cir-dot "+kind, cx:x, cy:y, r:4.5, "data-w":(of || []).join(" ")}));
  for (const id of data.order) {
    const part = data.parts[id], t = words[id];
    if (!t) continue;
    const g = el("g",{class:"cir-node", tabindex:"0", role:"button", "aria-pressed":"false", "data-part":id,
      "aria-label":t.name+(zh ? "。" : ". ")+t.powerWord+(zh ? "：" : ": ")+t.power+" "+t.signalWord+(zh ? "：" : ": ")+t.signal});
    const box = g.appendChild(el("rect",{class:"cir-box", rx:4})), name = g.appendChild(el("text",{class:"cir-t"},t.name));
    const lines = g.appendChild(el("g")), chips = (part.chips || []).map(c => ({rect:g.appendChild(el("rect",{class:"cir-chip", rx:2, height:22})),
      text:g.appendChild(el("text",{class:"cir-ct", "text-anchor":"middle"}, typeof c==="string" ? c : labelText[c.slot] || ""))}));
    svg.append(g);
    nodes[id] = {g, box, name, lines, chips};
  }
  const probe = svg.appendChild(el("text",{class:"cir-s", visibility:"hidden", "aria-hidden":"true"}));
  wideBox.append(svg);
  const widthOf = text => { probe.textContent = text; return probe.getComputedTextLength(); };
  // A sub-line that does not fit its box is set in two rows: broken at a " · " if it has one, else between words.
  function wrap(text, room) {
    if (widthOf(text)<=room) return [text];
    const dot = text.indexOf(" · ");
    if (dot>0) return [text.slice(0,dot), text.slice(dot+3)];
    const parts = text.split(" ");
    let best = null;                       // the break that leaves the two rows nearest in length
    for (let i = 1; i<parts.length; i++) { const rows = [parts.slice(0,i).join(" "), parts.slice(i).join(" ")], longer = Math.max(widthOf(rows[0]), widthOf(rows[1])); if (!best || longer<best.longer) best = {rows, longer}; }
    return best ? best.rows : [text];
  }
  let edges = {};
  const edge = (ref, offset = 0) => { const [part,side] = ref.split("."); return edges[part][side]+offset; };
  const place = v => typeof v==="number" ? v : Array.isArray(v) ? (edge(v[0])+edge(v[1]))/2 : (m => edge(m[1], m[2] ? +m[2] : 0))(/^(\w+\.[lrtb])([+-]\d+)?$/.exec(v));
  function layWide(scale) {
    const k = scale<1 ? 1/scale : 1, compact = scale<COMPACT;          // words keep their size on screen: they are drawn 1/scale larger
    svg.style.setProperty("--k",k.toFixed(4)); svg.classList.toggle("is-compact",compact);
    // lines keep their weight on screen too (3.5 and 1.6 px at every scale)
    for (const [name,px] of [["--w-power",3.5],["--w-signal",1.6],["--w-flow",3.2]]) svg.style.setProperty(name,(px*k).toFixed(3)+"px");
    edges = {};
    for (const [id,node] of Object.entries(nodes)) {
      const part = data.parts[id], t = words[id], [x,y0,w0,h0] = part.box;
      const y = part.below ? Math.max(y0, edges[part.below[0]].b+part.below[compact ? 2 : 1]) : y0;       // under a box that has grown taller
      // a box is never narrower than its title and 12 px each side on screen; it widens to its `grow` side
      const title = node.name.getComputedTextLength(), beside = part.lineBeside && t.lines[0] ? widthOf(t.lines[0])+12*k : 0;
      const grown = title+beside+24*k>w0 && part.grow, w = grown ? Math.ceil(title+beside+24*k) : w0, pad = grown ? 12*k : 14;
      const l = part.grow==="left" ? x+w0-w : x;
      let base = y+(h0<50 ? 25 : 27)*k;
      node.name.setAttribute("x",l+pad); node.name.setAttribute("y",base);
      node.lines.replaceChildren();
      if (part.lineBeside) { if (t.lines[0]) node.lines.append(el("text",{class:"cir-s", x:l+w-pad, y:base, "text-anchor":"end"}, t.lines[0])); }
      else {
        const shown = compact ? t.lines.slice(0,1) : t.lines, chipRoom = part.chipsBeside ? part.chips.length*(part.chipWidth+6)+8 : 0;
        shown.flatMap(line => wrap(line, w-2*pad-chipRoom)).forEach((row,i) => { base += (i ? 16 : 18)*k; node.lines.append(el("text",{class:"cir-s", x:l+pad, y:base}, row)); });
      }
      let bottom = base+9*k;
      if (node.chips.length) {
        // chips keep 18 px on screen at least; their gaps give way first
        const cw = Math.max(part.chipWidth, (part.chipWidth<30 ? 18 : 32)*k), n = node.chips.length, gap = Math.max(3, Math.min(6, (w-2*pad-n*cw)/(n-1 || 1)));
        const top = part.chipsBeside ? y+(h0-22)/2 : base+(part.chipWidth>100 ? 12 : 10)*k;
        let cx = part.chipsBeside ? l+w-pad-n*cw-(n-1)*gap : l+pad;
        for (const chip of node.chips) { chip.rect.setAttribute("x",cx); chip.rect.setAttribute("y",top); chip.rect.setAttribute("width",cw); chip.text.setAttribute("x",cx+cw/2); chip.text.setAttribute("y",top+11+4.2*k); cx += cw+gap; }
        if (!part.chipsBeside) bottom = top+22+8;
      }
      const h = Math.max(h0, Math.ceil(bottom-y));
      node.box.setAttribute("x",l); node.box.setAttribute("y",y); node.box.setAttribute("width",w); node.box.setAttribute("height",h);
      edges[id] = {l, r:l+w, t:y, b:y+h};
    }
    for (const [id,made] of Object.entries(wires)) {
      const d = data.wires[id].path.replace(/\{(\w+\.[lrtb])([+-]\d+)?\}/g, (all,ref,offset) => edge(ref, offset ? +offset : 0));
      made.line.setAttribute("d",d); if (made.flow) made.flow.setAttribute("d",d);
      // the rows of one label keep their pitch on screen, so rows after the first move down as the scale falls
      const first = made.labels.length ? place(made.labels[0].y) : 0;
      let pushed = 0;
      for (const label of made.labels) {
        const lx = place(label.x), ly = first+(place(label.y)-first)*k+pushed, cut = label.text.indexOf(" ");
        label.node.textContent = label.text; label.node.setAttribute("x",lx); label.node.setAttribute("y",ly);
        if (!label.second) continue;
        const two = lx+label.node.getComputedTextLength()>label.limit;       // too long for its place: two rows, and the rows under it move down
        if (two) { label.node.textContent = label.text.slice(0,cut); pushed += 14*k; }
        label.second.textContent = two ? label.text.slice(cut+1) : ""; label.second.setAttribute("x",lx); label.second.setAttribute("y",ly+14*k);
      }
    }
    // the drawing ends 40 under its lowest box (the XSHUT run passes 28 under the power bank), so a box that has moved down stays inside
    svg.setAttribute("viewBox",`0 0 ${W} ${Math.max(H, ...Object.values(edges).map(e => Math.ceil(e.b)+40))}`);
  }

  // ---- the ladder of cards (phones, and any window too narrow for the drawing) ----
  const lsvg = el("svg",{class:"cir-spines", "aria-hidden":"true", focusable:"false"}), ladderDefs = arrowDefs("cir-arrow-l");
  ladder.append(lsvg);
  function layLadder() {
    lsvg.replaceChildren(ladderDefs);
    const L = ladder.getBoundingClientRect();
    if (!L.width) return;
    const r = {}, f = v => v.toFixed(1), plan = data.ladder;
    for (const id of plan.rows) { const q = rows[id].getBoundingClientRect(), hq = rows[id].querySelector(".cir-head").getBoundingClientRect();
      r[id] = {t:q.top-L.top, b:q.bottom-L.top, l:q.left-L.left, r:q.right-L.left, c:(hq.top+hq.bottom)/2-L.top}; }
    lsvg.setAttribute("viewBox",`0 0 ${f(L.width)} ${f(L.height)}`);
    const tapY = key => key.endsWith("+") ? r[key.slice(0,-1)].c+14 : r[key].c;
    const known = route => data.wires[route[0]].kind!=="unknown";
    // One spine per kind. Each stretch between two taps is drawn once and names every line that runs through it.
    const spine = (kind, x, side, routes, marker) => {
      const live = routes.filter(known), ys = [...new Set(live.flatMap(([,a,b]) => [tapY(a),tapY(b)]))].sort((a,b) => a-b);
      for (let i = 0; i<ys.length-1; i++) {
        const through = live.filter(([,a,b]) => Math.min(tapY(a),tapY(b))<=ys[i]+.01 && Math.max(tapY(a),tapY(b))>=ys[i+1]-.01);
        if (!through.length) continue;
        const made = drawWire(lsvg, through.map(route => route[0]).join(" "), kind, {});
        const d = `M${x},${f(ys[i])} V${f(ys[i+1])}`; made.line.setAttribute("d",d); made.flow.setAttribute("d",d);
        made.flow.dataset.up = through.filter(([,a,b]) => tapY(a)>tapY(b)).map(route => route[0]).join(" ");
        made.flow.dataset.both = through.filter(route => route[3]==="both").map(route => route[0]).join(" ");
      }
      // stubs: one between each tap and its card
      const taps = new Map();
      for (const route of routes) for (const [key,role] of [[route[1],"from"],[route[2],"to"]]) { if (!taps.has(key)) taps.set(key,[]); taps.get(key).push({wire:route[0], role, both:route[3]==="both", known:known(route)}); }
      for (const [key,uses] of taps) {
        const id = key.replace("+",""), y = tapY(key), cardX = side==="left" ? r[id].l : r[id].r, some = uses.filter(u => u.known);
        if (!some.length) {            // only unknown lines end here: a dashed stub with an open ring, which never flows
          lsvg.append(el("path",{class:"cir-w unknown", d:`M${f(cardX)},${f(y)} H${x}`, "data-w":uses.map(u => u.wire).join(" ")}), el("circle",{class:"cir-ring", r:4, cx:x, cy:f(y), "data-w":uses.map(u => u.wire).join(" ")}));
          continue;
        }
        const receives = some.some(u => u.role==="to" || u.both);
        const made = drawWire(lsvg, some.map(u => u.wire).join(" "), kind, marker && receives ? {"marker-end":"url(#cir-arrow-l)"} : {});
        const d = `M${x},${f(y)} H${f(cardX)}`; made.line.setAttribute("d",d); made.flow.setAttribute("d",d);        // drawn from the spine to the card
        made.flow.dataset.up = some.filter(u => u.role==="from" && !u.both).map(u => u.wire).join(" ");               // these run the other way
        made.flow.dataset.both = some.filter(u => u.both).map(u => u.wire).join(" ");
      }
    };
    const px = 13, sx = +(L.width-13).toFixed(1);
    spine("power", px, "left", plan.power, false);
    spine("signal", sx, "right", plan.signal, true);
    for (const [wire,a,b,kind,dx] of plan.direct) {
      const x = dx>0 ? r[a].l+dx : r[a].r+dx, made = drawWire(lsvg, wire, kind, kind==="signal" ? {"marker-end":"url(#cir-arrow-l)"} : {});
      const d = `M${f(x)},${f(r[a].b)} V${f(r[b].t)}`; made.line.setAttribute("d",d); if (made.flow) made.flow.setAttribute("d",d);
    }
    for (const [wire,id] of plan.own) {         // a card with a source of its own: a short tap from a dot
      const made = drawWire(lsvg, wire, "power", {}), d = `M${px},${f(r[id].c)} H${f(r[id].l)}`;
      made.line.setAttribute("d",d); made.flow.setAttribute("d",d);
      lsvg.append(el("circle",{class:"cir-dot power", r:4.5, cx:px, cy:f(r[id].c), "data-w":wire}));
    }
    lsvg.append(el("circle",{class:"cir-dot power", r:4.5, cx:px, cy:f(tapY(plan.power[0][1])), "data-w":plan.power.map(route => route[0]).join(" ")}),
      el("circle",{class:"cir-dot signal", r:4.5, cx:sx, cy:f(r.main.c), "data-w":plan.signal.map(route => route[0]).join(" ")}));
  }

  // ---- choosing a part ----
  let pinned = null, shown = null, wide = false;
  function readOut(id) {
    if (!id) { out.innerHTML = idle; return; }
    const t = words[id], make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; };
    const first = document.createElement("div"), power = document.createElement("div"), signal = document.createElement("div");
    first.append(make("h3","",t.name), make("p","",t.lines.join(" ")));
    if (t.link) { const p = document.createElement("p"); p.className = "cir-go"; p.append(t.link.cloneNode(true)); first.append(p); }
    power.append(make("span","cir-kind p",t.powerWord), make("p","",t.power));
    signal.append(make("span","cir-kind s",t.signalWord), make("p","",t.signal));
    out.replaceChildren(first,power,signal);
  }
  function light(id) {
    const lit = id ? new Set([...data.parts[id].power, ...data.parts[id].signal]) : new Set(), any = list => list && list.split(" ").some(w => lit.has(w));
    for (const e of root.querySelectorAll("[data-w]")) {
      const on = any(e.dataset.w); e.classList.toggle("on",on);
      if (on && e.classList.contains("cir-flow")) {
        const mine = e.dataset.w.split(" ").filter(w => lit.has(w)), ups = (e.dataset.up || "").split(" "), both = (e.dataset.both || "").split(" ");
        e.classList.toggle("rev", ups.includes(mine[0])); if (e.dataset.both!==undefined) e.classList.toggle("both", both.includes(mine[0]));
      }
    }
  }
  function choose(id, force) {
    id = id && data.parts[id] && words[id] ? id : null;
    if (id===shown && !force) return;
    const before = shown; shown = id;
    root.classList.toggle("has-sel",!!id);
    for (const e of root.querySelectorAll("[data-part]")) {
      const me = e.dataset.part===id; e.classList.toggle("is-sel",me); e.classList.toggle("on", me || (!!id && data.parts[id].near.includes(e.dataset.part)));
    }
    for (const [part,row] of Object.entries(rows)) row.querySelector(".cir-head").setAttribute("aria-expanded", String(part===id && !wide));
    for (const [part,node] of Object.entries(nodes)) node.g.setAttribute("aria-pressed", String(part===pinned));
    if (wide) { if (id!==before || force) readOut(id); } else layLadder();      // an open card changes the ladder's heights
    light(id);
  }

  // ---- which of the two shows, and its size ----
  let laidFor = "", queued = 0;
  const widths = () => root.clientWidth+" "+band.clientWidth;
  function lay() {
    const inner = root.clientWidth, full = band.clientWidth-32;
    laidFor = widths();
    if (!inner) return;
    const width = inner>=W ? inner : Math.min(W, full), scale = width/W;
    wide = scale>=MIN_SCALE;
    root.classList.toggle("is-wide",wide); root.classList.toggle("is-ladder",!wide); band.classList.toggle("cir-on-ladder",!wide);
    if (wide) { wideBox.style.width = width+"px"; wideBox.style.marginLeft = wideBox.style.marginRight = ((inner-width)/2)+"px"; layWide(scale); }
    choose(shown,true);
  }

  const partOf = target => { const e = target && target.closest ? target.closest("[data-part]") : null; return e && root.contains(e) ? e.dataset.part : null; };
  wideBox.addEventListener("pointerover", e => { const id = e.pointerType==="mouse" && partOf(e.target); if (id) choose(id); });
  wideBox.addEventListener("pointerout", e => { if (e.pointerType==="mouse" && partOf(e.target) && !partOf(e.relatedTarget)) choose(pinned); });
  wideBox.addEventListener("focusin", e => { const id = partOf(e.target); if (id) choose(id); });
  wideBox.addEventListener("focusout", e => { if (partOf(e.target)) choose(pinned); });
  root.addEventListener("click", e => {
    const id = partOf(e.target);
    if (!id || e.target.closest("a")) return;
    pinned = id===pinned ? null : id; choose(pinned,true);
  });
  root.addEventListener("keydown", e => {
    const node = e.target.closest ? e.target.closest(".cir-node") : null;
    if (node && (e.key==="Enter" || e.key===" ")) { e.preventDefault(); pinned = pinned===node.dataset.part ? null : node.dataset.part; choose(node.dataset.part,true); }
    else if (e.key==="Escape" && (pinned || shown)) { pinned = null; choose(null,true); }
  });
  // a tap or a click anywhere outside the parts lets the chosen part go, so touch never leaves one stuck
  document.addEventListener("click", e => {
    if (!pinned || partOf(e.target) || (e.target.closest && e.target.closest(".cir-readout"))) return;
    pinned = null; choose(null,true);
  });

  root.classList.add("is-live");
  lay();
  // The layout follows the band's width only. The band's height changes with the layout itself (a readout opens, the drawing
  // grows), so a change of height is passed over, and the layout is done in the next frame, outside the observer's own turn.
  const resized = () => { if (widths()===laidFor) return; cancelAnimationFrame(queued); queued = requestAnimationFrame(lay); };
  if ("ResizeObserver" in window) new ResizeObserver(resized).observe(band); else addEventListener("resize",resized);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(lay);
  // a link from another page to a part of the drawing: ?part=cam
  const asked = new URLSearchParams(location.search).get("part");
  if (asked && data.parts[asked]) { pinned = asked; choose(asked,true); }
})();
