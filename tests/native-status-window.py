import argparse, ctypes, http.server, importlib.util, json, os, shutil, subprocess, tempfile, threading, time, queue
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("status_helpers", ROOT / "tests/native-plugin-window.py")
helpers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helpers)
resources = helpers.resources

class NativeUi:
    def __init__(self, process):
        resources.helpers.position_native_window(process)
        self.process=subprocess.Popen(["powershell.exe","-NoProfile","-MTA","-File",str(ROOT/"tests/helpers/native-uia.ps1"),"-TargetPid",str(process.pid)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding="utf8",bufsize=1)
        self.lines=queue.Queue()
        threading.Thread(target=lambda:[self.lines.put(line) for line in self.process.stdout],daemon=True).start()
    def command(self, action="query", **params):
        self.process.stdin.write(json.dumps(dict(action=action,**params),ensure_ascii=False)+"\n");self.process.stdin.flush()
        try:reply=json.loads(self.lines.get(timeout=28))
        except queue.Empty:raise RuntimeError("Native UIA timed out" if self.process.poll() is None else self.process.stderr.read())
        if not reply.get("ok"):raise RuntimeError(reply)
        return reply
    def close(self):
        if self.process.poll() is None:
            self.process.stdin.write('{"action":"quit"}\n');self.process.stdin.flush()
            try:self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:self.process.terminate()

def run(binary, output, size, reference):
    work = Path(tempfile.mkdtemp(prefix="pi-native-status-"))
    project, agent, home = work / "中文项目", work / "agent", work / "home"
    for path in [project, home / "roaming", home / "local"]:
        path.mkdir(parents=True, exist_ok=True)
    model = resources.helpers.MockModel
    model.requests = []
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), model)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    sid = resources.helpers.fixture(agent, project, server.server_port, history=True)
    ledger = work / "status.jsonl"
    extension = agent / "extensions/status-fixture.ts"
    extension.parent.mkdir(exist_ok=True)
    extension.write_text(r'''import {appendFileSync} from "node:fs";
const ledger=%s;
export default function(pi){pi.on("before_agent_start",async(event,ctx)=>{
 if(!event.prompt?.includes("status fixture"))return;
 ctx.ui.setStatus("10-first","  first  ");
 ctx.ui.setStatus("20-color","  \x1b[1;31m红色中文\x1b[0m\tX\r\n second line  ");
 ctx.ui.setStatus("90-literal","<tag>& literal");
 await ctx.ui.confirm("Status loaded","Inspect original status text and colors.");
 ctx.ui.setStatus("10-first",undefined);
 ctx.ui.setStatus("20-color","\x1b[38;2;12;34;56mWide " + "column ".repeat(100) + "\x1b[0m\n"+Array.from({length:25},(_,i)=>"status line "+i).join("\n"));
 await ctx.ui.confirm("Status updated","Inspect both scroll directions and preserved draft.");
 for(const key of ["10-first","20-color","90-literal"])ctx.ui.setStatus(key,undefined);
 await ctx.ui.confirm("Status removed","Fixture statuses are gone.");
 appendFileSync(ledger,JSON.stringify({completed:true})+"\n");
});}
''' % json.dumps(str(ledger)), encoding="utf8")
    (agent / "native-ui.json").write_text(json.dumps({"version":1,"theme":"light","locale":"zh-CN","soundEnabled":False}),encoding="utf8")
    reference_agent = work / "reference-agent"
    shutil.copytree(agent, reference_agent)
    ref_ledger = work / "reference-status.jsonl"
    path = reference_agent / "extensions/status-fixture.ts"
    path.write_text(path.read_text(encoding="utf8").replace(json.dumps(str(ledger)),json.dumps(str(ref_ledger))),encoding="utf8")
    env = dict(os.environ)
    for key in list(env):
        if key.upper().startswith(("PI_","XDG_","WEBVIEW2_")) or any(word in key.upper() for word in ["API_KEY","TOKEN","SECRET","PASSWORD","CREDENTIAL","ELECTRON_RUN_AS_NODE"]):env.pop(key,None)
    env.pop("NODE_PATH",None);env.pop("NODE_OPTIONS",None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/"roaming"),LOCALAPPDATA=str(home/"local"),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE="1",PI_TELEMETRY="0",PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in [ROOT/"native/target/debug/rust-pi.exe",ROOT/"native/target/release/rust-pi.exe"]:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(["where.exe","node"],text=True).splitlines()[0])
        launch=work/"rust-pi.exe";shutil.copy2(binary,launch)
        for dll in binary.parent.glob("*.dll"):shutil.copy2(dll,launch.parent/dll.name)
    log=output/f"{size}-status.log"
    try:
        with log.open("w",encoding="utf8") as handle:
            process=subprocess.Popen([str(launch),"--size",size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
            ui=NativeUi(process)
            def capture(marker):
                time.sleep(0.2)
                resources.helpers.capture_native(process,output/f"{size}-{marker}.png")
                print(json.dumps({"size":size,"step":marker}),flush=True)
            try:
                ui.command(contains="Memory comparison history 159")
                ui.command("value",role="Edit",value="status fixture")
                ui.command("query",role="Edit",expectedValue="status fixture")
                ui.command("invoke",name="发送",enabled=True)
                initial=ui.command(contains="first 红色中文")
                assert "second line <tag>& literal" in initial["name"],initial
                capture("loaded");assert not model.requests
                ui.command("value",role="Edit",value="status draft")
                ui.command("invoke",name="确认",enabled=True)
                updated=ui.command(contains="status line 24",absent=["first"])
                ui.command("query",role="Edit",expectedValue="status draft")
                capture("updated");assert not model.requests
                scroll=ui.command(contains="status line 24",role="Text")
                user=ctypes.windll.user32;user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
                x,y,width,height=scroll["rect"];user.SetCursorPos(int(x+min(width/2,200)),int(y+min(height/2,30)))
                time.sleep(.12);user.mouse_event(0x1000,0,0,1200,0);time.sleep(.12);user.mouse_event(0x0800,0,0,ctypes.c_uint32(-1200).value,0)
                time.sleep(0.3)
                scrolled=ui.command(contains="status line 24",role="Text")
                assert scrolled["rect"][0]<scroll["rect"][0]-100 and scrolled["rect"][1]<scroll["rect"][1]-100,{"before":scroll,"after":scrolled}
                capture("scrolled")
                ui.command("invoke",name="确认",enabled=True)
                ui.command(contains="Status removed")
                end=time.monotonic()+3
                while True:
                    removed=ui.command("snapshot",pattern="first 红色中文|^Wide |status line")
                    if not removed["items"]:break
                    assert time.monotonic()<end,removed
                    time.sleep(.1)
                capture("removed");assert not model.requests
                ui.command("invoke",name="确认",enabled=True)
                ui.command(contains="Rune memory fixture response")
                ui.command("query",role="Edit",expectedValue="status draft")
                assert len(model.requests)==1;assert json.loads(ledger.read_text(encoding="utf8"))=={"completed":True}
                capture("completed")
                (output/f"{size}-native-state.json").write_text(json.dumps({"initial":initial,"updated":updated,"removed":removed},ensure_ascii=False),encoding="utf8")
            except Exception:
                if process.poll() is None:resources.helpers.capture_native(process,output/f"{size}-failure.png")
                print("Retained fixture: "+str(work),flush=True);raise
            finally:ui.close();resources.helpers.close_window(process)
        if reference:
            model.requests=[]
            electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME="light"),work)
            try:
                width,height=map(int,size.split("x"));electron.command("resize",width=width,height=height);electron.command("prompt",message="status fixture")
                electron.command("extension-wait",title="Status loaded")
                initial=electron.command("extension-status",text="second line")
                assert initial["text"].index("first")<initial["text"].index("红色中文")<initial["text"].index("<tag>& literal")
                assert any(color["color"]=="rgb(187, 0, 0)" and color["weight"]=="700" for color in initial["colors"]),initial
                electron.command("capture",path=str(output/f"{size}-electron-loaded.png"));electron.command("draft-set",text="status draft");electron.command("extension-action",action="confirm")
                electron.command("extension-wait",title="Status updated");updated=electron.command("extension-status",text="status line 24",absent=["first"])
                assert updated["height"]<=117.1;assert updated["scrollHeight"]>updated["height"];assert updated["scrollWidth"]>updated["clientWidth"];assert electron.command("composer-value")=="status draft"
                electron.command("capture",path=str(output/f"{size}-electron-updated.png"));electron.command("extension-status",text="status line 24",scroll=True);electron.command("capture",path=str(output/f"{size}-electron-scrolled.png"));electron.command("extension-action",action="confirm")
                electron.command("extension-wait",title="Status removed");electron.command("extension-status",absent=["first","status line","<tag>"]);electron.command("capture",path=str(output/f"{size}-electron-removed.png"));assert not model.requests
                electron.command("extension-action",action="confirm");electron.command("extension-wait",closed=True);electron.command("agent-idle");assert "Rune memory fixture response" in electron.command("status")["text"];assert len(model.requests)==1;assert electron.command("composer-value")=="status draft"
                assert json.loads(ref_ledger.read_text(encoding="utf8"))=={"completed":True}
            finally:electron.close()
        print(json.dumps({"size":size,"passed":["sdk-status-order","ansi-colors","unicode-and-literal-markup","status-update-delete","both-scroll-directions","viewport-height-cap","draft-preserved","one-model-request"]+(["same-as-original"] if reference else []),"workspace":str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()

if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("--native-exe",type=lambda value:Path(value).resolve(),default=ROOT/"native/target/debug/rust-pi.exe");parser.add_argument("--output",type=lambda value:Path(value).resolve(),default=ROOT/"artifacts/native-validation/extension-status");parser.add_argument("--size",default="900x650");parser.add_argument("--reference",action="store_true");args=parser.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
