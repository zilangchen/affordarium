/* Electronics chapter 02: the connection diagram's one data file.

   The drawing (circuit.js) is made from this file and from the words in the page. To change what the picture says,
   change it here:

   - parts: the twelve boxes on a 1040 x 624 drawing. `box` is x, y, width, height. `grow` is the side a box widens
     to when its title needs more room at a small scale; `below: [part, gap, compact gap]` keeps a box under
     another that has grown taller. `power` and `signal` are the lines that light when the part
     is chosen (its power route back to the source, and its signal routes); `near` are the parts that stay bright.
   - wires: `kind` is "power", "signal" or "unknown". An unknown line is drawn dashed and grey, ends in an open ring
     (`ring: [x, y]`) and never flows; when the fact is found, change its kind and the line turns solid.
     `path` runs from the source to the load (power) or the way the data travels (signal). A signal line carries an
     arrowhead at its end; `both` puts one at each end (I2C), `arrow` ("start", "end", "none") overrides.
     Each stretch of a rail is one wire, drawn once.
     `{d24.r}` in a path is a box's edge (l, r, t, b), so a line still meets a box that has grown; `{bank.b+28}` is an edge and an offset.
   - labels: [slot, x, y, anchor, level]. The words are in the page (the hidden list .cir-labels, slot = data-l).
     x and y may be a number, a box's edge with an offset ("hat.l-8"), or two edges for the point midway.
     Level 2 labels are details and leave the drawing in its compact state (scale under 0.92). A sixth entry
     is the x a label must end before: where it would run past, it is set in two rows, broken at its first space.
     The rows of one line's label keep their pitch on screen: rows after the first move down as the scale falls.
   - ladder: the same lines on the phone's ladder of cards. A power line runs along the left spine between two
     cards' taps, a signal line along the right spine; `direct` lines join two neighbouring cards.

   Sources of every connection: the Text thread's wiring table (28 rows), from the final report and the firmware. */
window.r6Circuit = {
  size:[1040,624],
  order:["bat","d24","mot","main","srv","cam","mcp","tof","vive","bcn","hat","bank"],
  parts:{
    bat:{box:[16,250,150,64],
      power:["p_bat","p_mot","p_5a","p_5r1","p_5srv","p_5r2","p_5main","p_5cam","p_33","p_33v","p_33m","p_33b","p_33t","p_33l","p_enc","p_mcp"], signal:[], near:["d24","mot","srv","main","cam"]},
    d24:{box:[230,215,170,134], grow:"right", chips:[{slot:"switch"}], chipWidth:112,
      power:["p_bat","p_mot","p_5a","p_5r1","p_5srv","p_5r2","p_5main","p_5cam","p_33","p_33v","p_33m","p_33b","p_33t","p_33l","p_enc","p_mcp"], signal:["s_pwm","s_dir"], near:["bat","main","mcp","mot"]},
    srv:{box:[270,70,150,74], grow:"left",
      power:["p_bat","p_5a","p_5r1","p_5srv"], signal:["s_srv"], near:["bat","d24","main"]},
    mot:{box:[150,440,326,60], chips:["FL","FR","RL","RR"], chipWidth:40, chipsBeside:true,
      power:["p_bat","p_mot","p_5a","p_5r1","p_5r2","p_5main","p_33l","p_enc"], signal:["s_pwm","s_dir","s_enc"], near:["bat","d24","main","mcp"]},
    main:{box:[530,80,180,330],
      power:["p_bat","p_5a","p_5r1","p_5r2","p_5main","p_33","p_33v","p_33m","p_33b","p_33t","p_33l","p_enc","p_mcp"],
      signal:["s_pwm","s_srv","s_enc","s_bus1","s_busR","s_bus_cam","s_bus_tof","s_vive","s_bcn","s_ref"], near:["bat","d24","srv","mot","mcp","cam","tof","vive","bcn","hat"]},
    mcp:{box:[530,460,180,70], grow:"right",
      power:["p_bat","p_5a","p_5r1","p_5r2","p_5main","p_33l","p_mcp"], signal:["s_bus1","s_dir","s_xshut"], near:["main","d24","tof"]},
    vive:{box:[820,70,170,56], grow:"left",
      power:["p_bat","p_5a","p_5r1","p_5r2","p_5main","p_33","p_33v"], signal:["s_vive"], near:["main"]},
    bcn:{box:[820,146,170,56], grow:"left",
      power:["p_bat","p_5a","p_5r1","p_5r2","p_5main","p_33","p_33m","p_33b"], signal:["s_bcn"], near:["main"]},
    cam:{box:[820,240,170,70], grow:"left",
      power:["p_bat","p_5a","p_5r1","p_5r2","p_5cam"], signal:["s_busR","s_bus_cam"], near:["bat","d24","main"]},
    tof:{box:[820,330,170,84], grow:"left", chips:["0","1","2","3","4","5"], chipWidth:20,
      power:["p_bat","p_5a","p_5r1","p_5r2","p_5main","p_33","p_33m","p_33t"], signal:["s_busR","s_bus_tof","s_xshut"], near:["main","mcp"]},
    hat:{box:[820,459,170,62], grow:"left",
      power:["p_bank"], signal:["s_ref"], near:["bank","main"]},
    bank:{box:[820,544,170,40], grow:"left", lineBeside:true, below:["hat",24,24],
      power:["p_bank"], signal:[], near:["hat"]}
  },
  wires:{
    p_bat:{kind:"power", path:"M{bat.r},282 H{d24.l}", labels:[["bat",["bat.r","d24.l"],274,"middle"]]},
    p_mot:{kind:"power", path:"M300,{d24.b} V{mot.t}", labels:[["motor.1",292,392,"end"],["motor.2",292,406,"end"]]},
    p_5a:{kind:"power", path:"M248,{d24.t} V36", labels:[["5v",240,180,"end"]]},
    p_5r1:{kind:"power", path:"M248,36 H345"},
    p_5srv:{kind:"power", path:"M345,36 V{srv.t}"},
    p_5r2:{kind:"power", path:"M345,36 H620", labels:[["rail",500,28,"middle"]]},
    p_5main:{kind:"power", path:"M620,36 V{main.t}"},
    p_5cam:{kind:"power", path:"M620,36 H1026 V260 H1012 a6,6 0 0 0 -12,0 H{cam.r}"},
    p_bank:{kind:"power", path:"M905,{bank.t} V{hat.b}", labels:[["usb",915,"bank.t-8","start",2]]},
    p_33:{kind:"power", path:"M680,{main.t} V56 H1006 V98", labels:[["u33.1",765,72,"middle"]]},
    p_33v:{kind:"power", path:"M1006,98 H{vive.r}"},
    p_33m:{kind:"power", path:"M1006,98 V174"},
    p_33b:{kind:"power", path:"M1006,174 H{bcn.r}"},
    p_33t:{kind:"power", path:"M1006,174 V350 H{tof.r}"},
    p_33l:{kind:"power", path:"M{main.l},388 H520 V478", labels:[["uenc.2",532,451,"start"]]},
    p_enc:{kind:"power", path:"M520,478 H494 a6,6 0 0 0 -12,0 H{mot.r}"},
    p_mcp:{kind:"power", path:"M520,478 H{mcp.l}"},
    s_pwm:{kind:"signal", path:"M{main.l},262 H{d24.r}", labels:[["pwm.1",["d24.r","main.l"],241,"middle"],["pwm.2",["d24.r","main.l"],254,"middle",2]]},
    s_dir:{kind:"signal", path:"M{mcp.l},495 H488 V320 H{d24.r}", labels:[["dir",["d24.r","main.l"],312,"middle"]]},
    s_enc:{kind:"signal", path:"M{mot.r},470 H482 a6,6 0 0 1 12,0 H508 V380 H{main.l}", labels:[["enc",532,427,"start"]]},
    s_srv:{kind:"signal", path:"M{main.l},110 H{srv.r}", labels:[["srv.1",["srv.r","main.l"],90,"middle"],["srv.2",["srv.r","main.l"],103,"middle",2]]},
    s_bus1:{kind:"signal", both:true, path:"M695,{main.b} V{mcp.t}", labels:[["i2c",703,440,"start"]]},
    s_busR:{kind:"signal", both:true, arrow:"start", path:"M{main.r},300 H796", labels:[["bus.1",716,320,"start",1,794],["bus.2",716,334,"start",2],["bus.3",716,348,"start",2]]},
    s_bus_cam:{kind:"signal", both:true, arrow:"end", path:"M796,300 V275 H{cam.l}"},
    s_bus_tof:{kind:"signal", both:true, arrow:"end", path:"M796,300 V372 H{tof.l}"},
    s_xshut:{kind:"signal", path:"M690,{mcp.b} V{bank.b+28} H1006 V395 H{tof.r}", labels:[["xshut",698,575,"start"]]},
    s_vive:{kind:"signal", path:"M{vive.l},98 H{main.r}", labels:[["vive",["main.r","vive.l"],90,"middle"]]},
    s_bcn:{kind:"signal", path:"M{bcn.l},174 H{main.r}", labels:[["bcn",["main.r","bcn.l"],166,"middle"]]},
    s_ref:{kind:"signal", both:true, path:"M{main.r},385 H756 V490 H{hat.l}", labels:[["ref.1",764,444,"start"],["ref.2",764,458,"start",2]]}
  },
  // [kind, x, y, the lines that light it]
  junctions:[["power",248,36,["p_5a"]],["power",345,36,["p_5r1"]],["power",620,36,["p_5r2"]],["power",1006,98,["p_33"]],["power",1006,174,["p_33m"]],
             ["power",520,478,["p_33l"]],["signal",796,300,["s_busR"]]],
  ladder:{
    rows:["bat","d24","mot","main","srv","cam","mcp","tof","vive","bcn","hat"],
    // [wire, from, to]: "d24+" is the driver's second tap, its 5 V output, 14 px under the first
    power:[["p_bat","bat","d24"],["p_5main","d24+","main"],["p_5srv","d24+","srv"],["p_5cam","d24+","cam"],
           ["p_enc","main","mot"],["p_mcp","main","mcp"],["p_33t","main","tof"],["p_33v","main","vive"],["p_33b","main","bcn"]],
    signal:[["s_pwm","main","d24"],["s_enc","mot","main"],["s_srv","main","srv"],["s_bus_cam","main","cam","both"],["s_bus1","main","mcp","both"],
            ["s_bus_tof","main","tof","both"],["s_vive","vive","main"],["s_bcn","bcn","main"],["s_ref","main","hat","both"]],
    direct:[["p_mot","d24","mot","power",34],["s_xshut","mcp","tof","signal",-34]],
    own:[["p_bank","hat"]]
  }
};
