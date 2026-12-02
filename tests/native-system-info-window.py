import argparse,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("info_helpers",ROOT/"tests/native-plugin-window.py");helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
def run(binary,output,size,reference):
 work=Path(tempfile.mkdtemp(prefix="pi-native-system-info-"));project,agent,home=work/"中文项目",work/"agent",work/"home"
 for path in [project,home/"roaming",home/"local"]:path.mkdir(parents=True,exist_ok=True)
 (project/"AGENTS.md").write_text("Inspection fixture system prompt.\n",encoding="utf8")
 model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(("127.0.0.1",0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True)
 profiles=agent/"agents";profiles.mkdir(exist_ok=True);(profiles/"inspection-agent.md").write_text("---\nname: inspection-agent\ndescription: Inspection model-label fixture\nmodel: memory-fixture/fixture-model\nmodelIdentityVersion: 1\ntools: read\n---\nRead only.\n",encoding="utf8")
 ledger=work/"sdk.jsonl";extension=agent/"extensions/inspection.ts";extension.parent.mkdir(exist_ok=True);extension.write_text('import {appendFileSync} from "node:fs";export default function(pi){pi.on("session_start",(_e,ctx)=>{appendFileSync('+json.dumps(str(ledger))+',JSON.stringify({id:ctx.sessionManager.getSessionId()})+"\\n");});pi.registerTool({name:"inspect_fixture",label:"Inspect fixture",description:"Read-only inspection fixture.\\nPreserve the original description.",parameters:{type:"object",properties:{path:{type:"string",description:"A path to inspect."},mode:{enum:["first","second"],default:"first"},values:{type:"array",items:{anyOf:[{type:"number"},{type:"null"}]}}},required:["path"]},promptGuidelines:["Keep original files unchanged."],async execute(){throw new Error("Inspection must never execute the fixture tool");}});}',encoding="utf8")
 from PIL import Image
 image=work/"草稿图片.png";Image.new("RGB",(32,16),"#2764d8").save(image);models=json.loads((agent/"models.json").read_text(encoding="utf8"));models["providers"]["memory-fixture"]["models"][0]["input"]=["text","image"];(agent/"models.json").write_text(json.dumps(models),encoding="utf8")
 (agent/"native-ui.json").write_text(json.dumps({"version":1,"theme":"light","locale":"zh-CN"}),encoding="utf8");reference_agent=work/"reference-agent";shutil.copytree(agent,reference_agent);ref_ledger=work/"reference-sdk.jsonl";path=reference_agent/"extensions/inspection.ts";path.write_text(path.read_text(encoding="utf8").replace(json.dumps(str(ledger)),json.dumps(str(ref_ledger))),encoding="utf8")
 events=[{"t":6,"type":"tap","key":"system-info"},{"t":11,"type":"move","key":"system-prompt-state"},{"t":12,"type":"mark","name":"system-loaded"},{"t":13,"type":"tap","key":"composer"},{"t":13.2,"paste":{"png":str(image)}},{"t":14,"paste":"editable inspector draft"},{"t":15,"type":"tap","key":"tools-info"},{"t":19,"type":"tap","key":"tool-detail-inspect_fixture"},{"t":22,"type":"mark","name":"tool-detail"},{"t":23,"type":"tap","key":"composer"},{"t":23.2,"type":"key","name":"a","cmd":True},{"t":23.4,"type":"key","name":"c","cmd":True},{"t":24,"type":"mark","name":"draft-still-editable"},{"t":24.3,"type":"tap","key":"tool-detail-Agent"},{"t":24.8,"type":"mark","name":"agent-model-label"},{"t":25.2,"type":"tap","key":"tools-info"},{"t":27,"type":"mark","name":"panel-closed"},{"t":28,"type":"tap","key":"tool-preset-popover-trigger"},{"t":29,"type":"tap","key":"tool-preset-none"},{"t":33,"type":"tap","key":"system-info"},{"t":37,"type":"move","key":"system-prompt-text"},{"t":38,"type":"mark","name":"system-populated"},{"t":39,"type":"tap","key":"composer"},{"t":39.2,"type":"key","name":"a","cmd":True},{"t":39.4,"type":"key","name":"c","cmd":True},{"t":39.8,"type":"move","key":"remove-image-0"},{"t":40,"type":"mark","name":"draft-after-recreate"},{"t":41,"type":"drag","x":276,"y":56,"dx":320,"dy":0,"dur":0.5},{"t":42,"type":"key","name":"c","cmd":True},{"t":43,"type":"mark","name":"system-text-copied"}]
 for event in events:
  if event["t"]>=25:event["t"]+=3
 script=work/"actions.json";script.write_text(json.dumps({"events":events}),encoding="utf8");env=dict(os.environ)
 for key in list(env):
  if key.upper().startswith(("PI_","XDG_","WEBVIEW2_")) or any(word in key.upper() for word in ["API_KEY","TOKEN","SECRET","PASSWORD","CREDENTIAL","ELECTRON_RUN_AS_NODE"]):env.pop(key,None)
 env.pop("NODE_PATH",None);env.pop("NODE_OPTIONS",None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/"roaming"),LOCALAPPDATA=str(home/"local"),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE="1",PI_TELEMETRY="0",PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
 launch=binary
 if binary in [ROOT/"native/target/debug/rust-pi.exe",ROOT/"native/target/release/rust-pi.exe"]:
  env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(["where.exe","node"],text=True).splitlines()[0]);launch=work/"rust-pi.exe";shutil.copy2(binary,launch)
  for dll in binary.parent.glob("*.dll"):shutil.copy2(dll,launch.parent/dll.name)
 try:
  log=output/f"{size}-inspection.log"
  with log.open("w",encoding="utf8") as handle:
   process=subprocess.Popen([str(launch),"--window-script",str(script),"--size",size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
   try:
    for marker in ["system-loaded","tool-detail","draft-still-editable","agent-model-label","panel-closed","system-populated","draft-after-recreate","system-text-copied"]:
     resources.wait_for(process,log,marker);assert not model.requests
     if marker=="system-text-copied":assert helpers.clipboard_text().strip()=="Inspection fixture system prompt.",repr(helpers.clipboard_text())
     if marker=="panel-closed":assert len([json.loads(line) for line in ledger.read_text(encoding="utf8").splitlines()])==1
     if marker in ["draft-still-editable","draft-after-recreate"]:assert helpers.clipboard_text()=="editable inspector draft",helpers.clipboard_text()
     resources.helpers.capture_native(process,output/f"{size}-{marker}.png");print(json.dumps({"size":size,"step":marker}),flush=True)
   except Exception:
    if process.poll() is None:resources.helpers.capture_native(process,output/f"{size}-failure.png")
    print("Retained fixture: "+str(work),flush=True);raise
   finally:resources.helpers.close_window(process)
  if reference:
   electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME="light"),work)
   try:
    width,height=map(int,size.split("x"));electron.command("resize",width=width,height=height);electron.command("inspection-toggle",panel="system");electron.command("capture",path=str(output/f"{size}-electron-system-loaded.png"));electron.command("draft-set",text="editable inspector draft");electron.command("images-add",paths=[str(image)]);electron.command("inspection-toggle",panel="tools");value=electron.command("inspection-tool",name="inspect_fixture");assert all(text in value for text in ["A path to inspect.","first, second","Keep original files unchanged."]);electron.command("capture",path=str(output/f"{size}-electron-tool-detail.png"));agent_description=electron.command("inspection-tool",name="Agent");assert "inspection-agent" in agent_description and "(fixture-model)" in agent_description,repr(agent_description[:300]);electron.command("capture",path=str(output/f"{size}-electron-agent-model-label.png"));assert electron.command("composer-value")=="editable inspector draft";assert len([json.loads(line) for line in ref_ledger.read_text(encoding="utf8").splitlines()])==1;assert not model.requests;electron.command("tool-preset-open");electron.command("tool-preset-choose",preset="none",waitApply=True);electron.command("inspection-toggle",panel="system");electron.command("capture",path=str(output/f"{size}-electron-system-populated.png"));assert "Inspection fixture system prompt." in electron.command("inspection-system");assert electron.command("composer-value")=="editable inspector draft";assert electron.command("draft-images")==1;assert not model.requests
   finally:electron.close()
  print(json.dumps({"size":size,"passed":["sdk-system-prompt","active-tool-selection","shared-parameter-fields","nonmodal-draft-editing","single-inspection-sdk-start","zero-model-requests","empty-and-populated-prompt","runtime-recreation-keeps-text-image-draft","select-and-copy-system-prompt","actual-agent-description-preserved"]+(["same-as-original"] if reference else []),"workspace":str(work)},ensure_ascii=False),flush=True)
 finally:server.shutdown();server.server_close()
if __name__=="__main__":
 p=argparse.ArgumentParser();p.add_argument("--native-exe",type=lambda value:Path(value).resolve(),default=ROOT/"native/target/debug/rust-pi.exe");p.add_argument("--output",type=lambda value:Path(value).resolve(),default=ROOT/"artifacts/native-validation/system-info");p.add_argument("--size",default="900x650");p.add_argument("--reference",action="store_true");args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
