(() => {
  "use strict";
  const data=window.r6Repository, frames=window.r6Simulation;
  const query=document.getElementById("query"),scope=document.getElementById("scope");
  const more=document.getElementById("more"),list=document.getElementById("file-list");
  const finalDirectory="hardware/mechanical/Robot Model/";
  const finalSources=new Set(["Finalproject model version4.0.zip","Gripper/Jaws.step","Gripper/Gripper_body.step","Gripper/Servo_rack.step"].map(name=>finalDirectory+name));
  let limit=22;
  function renderFiles() {
    const words=query.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const matchesScope = path => scope.value === "final" ? finalSources.has(path) : !scope.value || path.startsWith(scope.value+"/");
    const results=data.files.filter(([path])=>matchesScope(path)&&words.every(word=>path.toLowerCase().includes(word)));
    const fragment=document.createDocumentFragment();
    for(const [path,bytes] of results.slice(0,limit)) {
      const item=document.createElement("li"),link=document.createElement("a"),size=document.createElement("span");
      link.textContent=path;link.href=data.sourceRoot+"/"+path.split("/").map(encodeURIComponent).join("/");
      size.className="file-size";size.textContent=bytes<1024?bytes+" B":bytes<1024**2?(bytes/1024).toFixed(1)+" KiB":(bytes/1024**2).toFixed(1)+" MiB";
      item.append(link,size);fragment.append(item);
    }
    list.replaceChildren(fragment);more.hidden=limit>=results.length;
    document.getElementById("file-count").textContent=results.length?Math.min(limit,results.length)+" of "+results.length+" files":"No files match this search.";
    document.getElementById("search-hint").hidden = results.length > 0 || scope.value === "";
  }
  function resetFiles(){limit=22;renderFiles();}
  more.onclick=()=>{limit+=44;renderFiles();};
  query.oninput=resetFiles;scope.onchange=resetFiles;renderFiles();
  for (const shortcut of document.querySelectorAll("a[data-scope]")) {
    shortcut.addEventListener("click", () => {
      scope.value = shortcut.dataset.scope;
      if (!shortcut.hasAttribute("data-keep-query")) query.value = "";
      resetFiles();
    });
  }
  const slider=document.getElementById("sim-frame"),picture=document.getElementById("sim-picture");
  slider.max=frames.length-1;
  function showFrame(){
    const f=frames[Number(slider.value)],seconds=(f.elapsedMs/1000).toFixed(1);
    picture.src="simulation/"+f.image;picture.alt="Simulated gripper-camera exposure at "+seconds+" seconds.";
    document.getElementById("sim-readout").textContent=seconds+" s";
    document.getElementById("sim-caption").textContent="Cube bottom "+f.heightMm.toFixed(1)+" mm above the floor · "+(f.valid?"detected region "+f.w+" × "+f.h+" px":"no detected region");
  }
  slider.oninput=showFrame;showFrame();
})();
