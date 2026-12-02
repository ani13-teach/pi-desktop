import argparse,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("tool_resources",ROOT/"tests/native-resource-window.py");resources=importlib.util.module_from_spec(spec);spec.loader.exec_module(resources);helpers=resources.helpers
MODES=["none","read-only","full","default"]
DEFINITIONS=json.loads((ROOT/"native/resources/tool-presets.json").read_text(encoding="utf8"))
def selections(agent):
 files=list(agent.glob("sessions/**/*.jsonl"));assert len(files)==1,files
 entries=[json.loads(line) for line in files[0].read_text(encoding="utf8").splitlines()];return entries,[entry["data"]["tools"] for entry in entries if entry.get("customType")=="pi-desktop:tool-selection"]
def payload_tools(body):return sorted(tool.get("function",tool).get("name") for tool in body.get("tools",[]) or [])
def run(binary,output,size,reference,during):
 work=Path(tempfile.mkdtemp(prefix="pi-native-tool-presets-"));project,agent,home=work/"中文项目",work/"agent",work/"home"
 for path in [project,home/"roaming",home/"local"]:path.mkdir(parents=True,exist_ok=True)
 model=helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(("127.0.0.1",0),model);threading.Thread(target=server.serve_forever,daemon=True).start();helpers.fixture(agent,project,server.server_port)
 (agent/"native-ui.json").write_text(json.dumps({"version":1,"theme":"light","locale":"zh-CN","unknown":{"keep":True}}),encoding="utf8")
 if during:
  extension=agent/"extensions/tool-delay.ts";extension.parent.mkdir(exist_ok=True);extension.write_text('export default function(pi){pi.on("session_start",async()=>{await new Promise(resolve=>setTimeout(resolve,5000));});}',encoding="utf8")
 reference_agent=work/"reference-agent";shutil.copytree(agent,reference_agent)
 events=[]
 if during:events=[{"t":6,"type":"tap","key":"composer"},{"t":6.1,"paste":"/"}]
 for index,preset in enumerate(MODES):
  start=[8,34,60,86][index]
  events.extend([{"t":start,"type":"tap","key":"tool-preset-popover-trigger"},{"t":start+.5,"type":"mark","name":preset+"-menu"},{"t":start+2,"type":"tap","key":"tool-preset-"+preset},{"t":start+9,"type":"mark","name":preset+"-chosen"},{"t":start+9.2,"type":"tap","key":"composer"},{"t":start+9.3,"type":"key","name":"a","cmd":True},{"t":start+9.4,"paste":"tool preset "+preset},{"t":start+10,"type":"key","name":"Enter"},{"t":start+21,"type":"move","key":"tool-preset-popover-trigger"},{"t":start+22,"type":"mark","name":preset+"-reply"}])
 events.extend([{"t":112,"type":"tap","key":"tool-preset-popover-trigger"},{"t":114,"type":"tap","key":"tool-preset-none"},{"t":120,"type":"mark","name":"preferred-none"}])
 script=work/"actions.json";script.write_text(json.dumps({"events":events}),encoding="utf8")
 env=dict(os.environ)
 for key in list(env):
  if key.upper().startswith(("PI_","XDG_","WEBVIEW2_")) or any(word in key.upper() for word in ["API_KEY","TOKEN","SECRET","PASSWORD","CREDENTIAL","ELECTRON_RUN_AS_NODE"]):env.pop(key,None)
 env.pop("NODE_PATH",None);env.pop("NODE_OPTIONS",None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/"roaming"),LOCALAPPDATA=str(home/"local"),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE="1",PI_TELEMETRY="0",PI_NATIVE_CWD=str(project))
 launch=binary
 if binary in [ROOT/"native/target/debug/rust-pi.exe",ROOT/"native/target/release/rust-pi.exe"]:
  env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(["where.exe","node"],text=True).splitlines()[0]);launch=work/"rust-pi.exe";shutil.copy2(binary,launch)
  for dll in binary.parent.glob("*.dll"):shutil.copy2(dll,launch.parent/dll.name)
 try:
  log=output/f"{size}-tools.log"
  with log.open("w",encoding="utf8") as handle:
   process=subprocess.Popen([str(launch),"--window-script",str(script),"--size",size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
   try:
    for index,preset in enumerate(MODES):
     for step in ["menu","chosen","reply"]:
      marker=preset+"-"+step;resources.wait_for(process,log,marker)
      if step=="chosen":assert json.loads((agent/"native-ui.json").read_text(encoding="utf8"))["toolPreset"]==preset
      if step=="reply":
       assert len(model.requests)==index+1,len(model.requests);entries,tools=selections(agent);assert tools[-1]==DEFINITIONS[preset],tools;assert len([entry for entry in entries if entry.get("type")=="message" and entry["message"].get("role")=="user"])==index+1
      helpers.capture_native(process,output/f"{size}-{marker}.png");print(json.dumps({"size":size,"step":marker}),flush=True)
    resources.wait_for(process,log,"preferred-none");entries,tools=selections(agent);assert tools[-1]==[];assert json.loads((agent/"native-ui.json").read_text(encoding="utf8"))["unknown"]=={"keep":True};assert len(model.requests)==4
   except Exception:
    if process.poll() is None:helpers.capture_native(process,output/f"{size}-failure.png")
    print("Retained fixture: "+str(work),flush=True);raise
   finally:helpers.close_window(process)
  script.write_text(json.dumps({"events":[{"t":6,"type":"tap","key":"tool-preset-popover-trigger"},{"t":7,"type":"move","key":"tool-preset-label-none"},{"t":8,"type":"mark","name":"preferred-restored"}]}),encoding="utf8");log=output/f"{size}-restart.log"
  with log.open("w",encoding="utf8") as handle:
   process=subprocess.Popen([str(launch),"--window-script",str(script),"--size",size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
   try:resources.wait_for(process,log,"preferred-restored");helpers.capture_native(process,output/f"{size}-preferred-restored.png");assert len(model.requests)==4
   finally:helpers.close_window(process)
  original_payloads=[payload_tools(body) for body in model.requests]
  if reference:
   electron=helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME="light"),work)
   try:
    width,height=map(int,size.split("x"));electron.command("resize",width=width,height=height)
    for index,preset in enumerate(MODES):
     if during and index==0:electron.command("draft-set",text="/");time.sleep(.5)
     electron.command("tool-preset-open");electron.command("capture",path=str(output/f"{size}-electron-{preset}-menu.png"));electron.command("tool-preset-choose",preset=preset,waitApply=index>0 or during);electron.command("draft-set",text="tool preset "+preset);electron.command("composer-key",key="Enter");deadline=time.monotonic()+30
     while len(model.requests)<index+5 and time.monotonic()<deadline:time.sleep(.1)
     assert len(model.requests)==index+5;electron.command("agent-idle");assert payload_tools(model.requests[-1])==original_payloads[index],{preset:[original_payloads[index],payload_tools(model.requests[-1])]};entries,tools=selections(reference_agent);assert tools[-1]==DEFINITIONS[preset];electron.command("capture",path=str(output/f"{size}-electron-{preset}-reply.png"))
    electron.command("tool-preset-open");electron.command("tool-preset-choose",preset="none",waitApply=True);assert len(model.requests)==8
   except Exception:
    print("Retained reference fixture: "+str(work),flush=True);print(electron.command("status"),flush=True);raise
   finally:electron.close()
  print(json.dumps({"size":size,"during":during,"passed":["four-presets","real-sdk-tool-selection","chat-only-runtime-recreation","same-session-history","preference-restart","unknown-preferences-preserved","zero-extra-prompts"]+(["same-model-tool-payloads-as-original"] if reference else []),"workspace":str(work)},ensure_ascii=False),flush=True)
 finally:server.shutdown();server.server_close()
if __name__=="__main__":
 p=argparse.ArgumentParser();p.add_argument("--native-exe",type=lambda value:Path(value).resolve(),default=ROOT/"native/target/debug/rust-pi.exe");p.add_argument("--output",type=lambda value:Path(value).resolve(),default=ROOT/"artifacts/native-validation/tool-presets");p.add_argument("--size",default="900x650");p.add_argument("--reference",action="store_true");p.add_argument("--during",action="store_true");args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference,args.during)
