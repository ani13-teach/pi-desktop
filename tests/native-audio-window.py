import argparse,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("audio_resources",ROOT/"tests/native-resource-window.py");resources=importlib.util.module_from_spec(spec);spec.loader.exec_module(resources)
def records(path):return [json.loads(line) for line in path.read_text(encoding="utf8").splitlines()] if path.exists() else []
def run(binary,output,size,reference):
 work=Path(tempfile.mkdtemp(prefix="pi-native-audio-"));project,agent,home=work/"中文项目",work/"agent",work/"home"
 for path in [project,home/"roaming",home/"local"]:path.mkdir(parents=True,exist_ok=True)
 model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(("127.0.0.1",0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True)
 extensions=agent/"extensions";extensions.mkdir(exist_ok=True);(extensions/"audio.ts").write_text('export default function(pi){pi.on("before_agent_start",async(event,ctx)=>{if(event.prompt.includes("sound permission"))await ctx.ui.confirm("Sound permission fixture","Continue the local fixture response?");});}\n',encoding="utf8")
 (agent/"native-ui.json").write_text(json.dumps({"version":1,"theme":"light","locale":"zh-CN","unknown":{"keep":True}}),encoding="utf8");ref_agent=work/"reference-agent";shutil.copytree(agent,ref_agent);probe=work/"playback.jsonl"
 env=dict(os.environ)
 for key in list(env):
  if key.upper().startswith(("PI_","XDG_","WEBVIEW2_")) or any(word in key.upper() for word in ["API_KEY","TOKEN","SECRET","PASSWORD","CREDENTIAL","ELECTRON_RUN_AS_NODE"]):env.pop(key,None)
 env.pop("NODE_PATH",None);env.pop("NODE_OPTIONS",None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/"roaming"),LOCALAPPDATA=str(home/"local"),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE="1",PI_TELEMETRY="0",PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid,PI_NATIVE_AUDIO_PROBE=str(probe))
 launch=binary
 if binary in [ROOT/"native/target/debug/rust-pi.exe",ROOT/"native/target/release/rust-pi.exe"]:
  env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(["where.exe","node"],text=True).splitlines()[0]);launch=work/"rust-pi.exe";shutil.copy2(binary,launch)
  for dll in binary.parent.glob("*.dll"):shutil.copy2(dll,launch.parent/dll.name)
 events=[{"t":6,"type":"tap","key":"sound-enabled"},{"t":8,"type":"mark","name":"muted"},{"t":9,"type":"tap","key":"composer"},{"t":10,"paste":"muted sound fixture"},{"t":11,"type":"tap","key":"send"},{"t":17,"type":"mark","name":"muted-completion"},{"t":18,"type":"tap","key":"sound-disabled"},{"t":20,"type":"mark","name":"enabled"},{"t":21,"type":"tap","key":"composer"},{"t":22,"paste":"audible sound fixture"},{"t":23,"type":"tap","key":"send"},{"t":29,"type":"mark","name":"audible-completion"},{"t":30,"type":"tap","key":"composer"},{"t":31,"paste":"sound permission fixture"},{"t":32,"type":"tap","key":"send"},{"t":36,"type":"move","key":"allow"},{"t":37,"type":"mark","name":"dialog-notification"},{"t":39,"type":"tap","key":"allow"},{"t":45,"type":"mark","name":"dialog-completion"},{"t":46,"type":"tap","key":"sound-enabled"},{"t":49,"type":"mark","name":"muted-persisted"}]
 try:
  for iteration,actions,markers in [("first",events,["muted","muted-completion","enabled","audible-completion","dialog-notification","dialog-completion","muted-persisted"]),("restart",[{"t":5,"type":"move","key":"sound-disabled"},{"t":7,"type":"mark","name":"muted-restored"}],["muted-restored"])]:
   script=work/f"{iteration}.json";script.write_text(json.dumps({"events":actions}),encoding="utf8");log=output/f"{size}-{iteration}.log"
   with log.open("w",encoding="utf8") as handle:
    process=subprocess.Popen([str(launch),"--window-script",str(script),"--size",size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
    try:
     for marker in markers:
      resources.wait_for(process,log,marker);count={"muted":0,"muted-completion":0,"enabled":0,"audible-completion":1,"dialog-notification":2,"dialog-completion":3,"muted-persisted":3,"muted-restored":3}[marker];observed=records(probe);assert len(observed)==count,(marker,observed);assert all(record["ok"] for record in observed),observed
      if marker=="dialog-notification":assert len(model.requests)==2,len(model.requests)
      if marker in ["muted","muted-persisted","muted-restored"]:
       prefs=json.loads((agent/"native-ui.json").read_text(encoding="utf8"));assert prefs["soundEnabled"] is False;assert prefs["unknown"]=={"keep":True}
      resources.helpers.capture_native(process,output/f"{size}-{marker}.png");print(json.dumps({"size":size,"step":marker,"playbacks":count}),flush=True)
    except Exception:
     if process.poll() is None:resources.helpers.capture_native(process,output/f"{size}-failure.png")
     print("Retained fixture: "+str(work),flush=True);raise
    finally:resources.helpers.close_window(process)
  assert len(model.requests)==3,len(model.requests)
  if reference:
   electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(ref_agent),PI_COMPARE_THEME="light"),work)
   try:
    width,height=map(int,size.split("x"));electron.command("resize",width=width,height=height);electron.command("audio-monitor");electron.command("audio-toggle");electron.command("prompt",message="muted sound fixture");time.sleep(5);assert electron.command("audio-count")==0;electron.command("capture",path=str(output/f"{size}-electron-muted.png"));electron.command("audio-toggle");electron.command("prompt",message="audible sound fixture");electron.command("audio-count",expected=2);electron.command("capture",path=str(output/f"{size}-electron-enabled.png"));electron.command("prompt",message="sound permission fixture");electron.command("audio-count",expected=4);electron.command("capture",path=str(output/f"{size}-electron-dialog.png"));electron.command("audio-confirm");electron.command("audio-count",expected=6);assert len(model.requests)==6;electron.command("audio-toggle");assert electron.command("audio-preference") is False
   finally:electron.close()
  print(json.dumps({"size":size,"passed":["muted-completion-silent","native-waveout-playback","dialog-and-completion-notifications","no-duplicate-plays","sound-preference-restart","unknown-preferences-preserved","actual-local-model-requests"]+(["same-as-original"] if reference else []),"workspace":str(work)},ensure_ascii=False),flush=True)
 finally:server.shutdown();server.server_close()
if __name__=="__main__":
 p=argparse.ArgumentParser();p.add_argument("--native-exe",type=lambda value:Path(value).resolve(),default=ROOT/"native/target/debug/rust-pi.exe");p.add_argument("--output",type=lambda value:Path(value).resolve(),default=ROOT/"artifacts/native-validation/audio");p.add_argument("--size",default="900x650");p.add_argument("--reference",action="store_true");args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
