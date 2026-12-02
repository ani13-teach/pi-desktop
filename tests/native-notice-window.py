import argparse, ctypes, http.server, importlib.util, json, os, shutil, subprocess, tempfile, threading, time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("notice_helpers",ROOT/"tests/native-status-window.py")
helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers)
resources=helpers.resources

def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix="pi-native-notices-"));project=work/"中文项目";agent=work/"agent";home=work/"home"
    for path in [project,home/"roaming",home/"local"]:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[]
    server=http.server.ThreadingHTTPServer(("127.0.0.1",0),model);threading.Thread(target=server.serve_forever,daemon=True).start()
    sid=resources.helpers.fixture(agent,project,server.server_port,history=True)
    extension=agent/"extensions/notices-fixture.ts";extension.parent.mkdir(exist_ok=True)
    extension.write_text(r'''export default function(pi){pi.on("before_agent_start",async(event,ctx)=>{
 if(!event.prompt?.includes("notice fixture"))return;
 ctx.ui.notify(" \ufeff \t\n ","info");
 for(let i=0;i<8;i++)ctx.ui.notify("Toast "+i+" 中文",["info","warning","error","success"][i%4]);
 await ctx.ui.confirm("Notice burst loaded","Inspect the notification queue before continuing.");
 ctx.ui.notify("Long notice HEAD\n"+Array.from({length:80},(_,i)=>"Long notice line "+i+" 中文"+" repeated-word".repeat(4)).join("\n"),"warning");
 await ctx.ui.confirm("Notice long loaded","Inspect long notification focus and scrolling before continuing.");
});}''',encoding="utf8")
    (agent/"native-ui.json").write_text(json.dumps({"version":1,"theme":"light","locale":"zh-CN","soundEnabled":False}),encoding="utf8")
    reference_agent=work/"reference-agent"
    if reference:shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(("PI_","XDG_","WEBVIEW2_")) or any(word in key.upper() for word in ["API_KEY","TOKEN","SECRET","PASSWORD","CREDENTIAL","ELECTRON_RUN_AS_NODE"]):env.pop(key,None)
    env.pop("NODE_PATH",None);env.pop("NODE_OPTIONS",None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/"roaming"),LOCALAPPDATA=str(home/"local"),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE="1",PI_TELEMETRY="0",PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in [ROOT/"native/target/debug/rust-pi.exe",ROOT/"native/target/release/rust-pi.exe"]:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(["where.exe","node"],text=True).splitlines()[0]);launch=work/"rust-pi.exe";shutil.copy2(binary,launch)
        for dll in binary.parent.glob("*.dll"):shutil.copy2(dll,launch.parent/dll.name)
    user=ctypes.windll.user32;user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
    try:
        with (output/f"{size}-notices.log").open("w",encoding="utf8") as log:
            process=subprocess.Popen([str(launch),"--size",size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
            def capture(step):
                resources.helpers.capture_native(process,output/f"{size}-{step}.png");print(json.dumps({"size":size,"step":step}),flush=True)
            try:
                ui.command(contains="Memory comparison history 159");ui.command("value",role="Edit",value="notice fixture");ui.command("invoke",name="发送",enabled=True)
                ui.command(contains="Notice burst loaded")
                toast=ui.command(name="Toast 7 中文",role="Pane");x,y,w,h=toast["rect"];user.SetCursorPos(int(x+w-8),int(y+h-3));time.sleep(.25)
                ui.command("value",role="Edit",value="notice draft 保留");capture("burst-hover")
                values=ui.command("snapshot",role="Pane",pattern=r"^Toast [3-7] 中文$")["items"];assert len(values)==5,values;assert not model.requests
                time.sleep(5.6);ui.command(name="Toast 7 中文",role="Pane");capture("hover-paused")
                viewport=ui.command(name="Chat messages")["rect"];user.SetCursorPos(int(viewport[0]+15),int(viewport[1]+15))
                deadline=time.monotonic()+35
                while ui.command("snapshot",role="Pane",pattern=r"^Toast \d+ 中文$")["items"]:
                    assert time.monotonic()<deadline;time.sleep(.3)
                capture("burst-expired");assert not model.requests
                ui.command("invoke",name="确认",enabled=True);ui.command(contains="Notice long loaded")
                long=ui.command(contains="Long notice HEAD",role="Pane");capture("long")
                ui.command("focus",contains="Long notice HEAD",role="Pane");viewport=ui.command(name="Chat messages")["rect"];user.SetCursorPos(int(viewport[0]+15),int(viewport[1]+15))
                time.sleep(5.6);ui.command(contains="Long notice HEAD",role="Pane");capture("focus-paused")
                before=ui.command(contains="Long notice HEAD",role="Text")["rect"]
                user.keybd_event(0x22,0,0,0);time.sleep(.08);user.keybd_event(0x22,0,2,0);time.sleep(.35)
                after=ui.command(contains="Long notice HEAD",role="Text")["rect"];assert after[1]<before[1]-20,{"before":before,"after":after};capture("keyboard-scrolled")
                assert not model.requests;ui.command("query",role="Edit",expectedValue="notice draft 保留")
                ui.command("invoke",name="确认",enabled=True);ui.command(name="发送",role="Button",enabled=True);assert len(model.requests)==1
                ui.command("focus",role="Edit");deadline=time.monotonic()+8
                while ui.command("snapshot",role="Pane",pattern="^Long notice HEAD")["items"]:
                    assert time.monotonic()<deadline;time.sleep(.2)
                capture("completed");ui.command("query",role="Edit",expectedValue="notice draft 保留")
            except Exception:
                if process.poll() is None:capture("failure")
                print("Retained fixture: "+str(work),flush=True);raise
            finally:ui.close();resources.helpers.close_window(process)
        if reference:
            model.requests=[];electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME="light"),work)
            try:
                width,height=map(int,size.split("x"));electron.command("resize",width=width,height=height);electron.command("prompt",message="notice fixture");electron.command("extension-wait",title="Notice burst loaded")
                values=electron.command("notices",text="Toast 7 中文");assert len(values)==5,values
                electron.command("draft-set",text="notice draft 保留");values=electron.command("notices",text="Toast 3 中文",hover=True);assert any(item["hovered"] for item in values),values
                time.sleep(5.6);assert len(electron.command("notices",text="Toast 7 中文"))==5
                electron.command("capture",path=str(output/f"{size}-electron-hover-paused.png"));electron.command("notices",leave=True);deadline=time.monotonic()+35
                while electron.command("notices"):
                    assert time.monotonic()<deadline;time.sleep(.3)
                electron.command("extension-action",action="confirm");electron.command("extension-wait",title="Notice long loaded")
                values=electron.command("notices",text="Long notice HEAD",focus=True,leave=True);assert values[0]["height"]<=500 and values[0]["scrollHeight"]>values[0]["clientHeight"],values
                time.sleep(5.6);assert electron.command("notices",text="Long notice HEAD")[0]["focused"]
                values=electron.command("notices",text="Long notice HEAD",page=True);assert values[0]["scrollTop"]>20,values
                electron.command("capture",path=str(output/f"{size}-electron-long-scrolled.png"));assert not model.requests
                electron.command("extension-action",action="confirm");electron.command("agent-idle");assert len(model.requests)==1;assert electron.command("composer-value")=="notice draft 保留"
            finally:electron.close()
        print(json.dumps({"size":size,"passed":["sdk-notify-burst-fifo","max-five-visible","original-text-types","hover-pauses-oldest","natural-expiry","keyboard-focus-pauses","long-notice-keyboard-scroll","draft-preserved","no-model-before-confirm","one-model-request"]+(["same-as-original"] if reference else []),"workspace":str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--native-exe",type=lambda value:Path(value).resolve(),default=ROOT/"native/target/debug/rust-pi.exe");p.add_argument("--size",default="900x650");p.add_argument("--output",type=lambda value:Path(value).resolve(),default=ROOT/"artifacts/native-validation/notices");p.add_argument("--reference",action="store_true");args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
