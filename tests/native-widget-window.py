import argparse, ctypes, http.server, importlib.util, json, os, shutil, subprocess, tempfile, threading, time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
PROMPT="widget fixture. Create the local test task with subject Live todo task 中文 after confirming the widget screens."
def agent_requests():return [body for body in Model.requests if not is_classifier(body)]
def is_classifier(body):return any("Return exactly one digit and nothing else" in str(item.get("content","")) or "Return only JSON exactly matching" in str(item.get("content","")) for item in body.get("messages",[]))
spec=importlib.util.spec_from_file_location("widget_helpers",ROOT/"tests/native-status-window.py")
helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers)
resources=helpers.resources

class Model(http.server.BaseHTTPRequestHandler):
    requests=[]
    def log_message(self,*_):pass
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers.get("Content-Length","0"))));type(self).requests.append(body)
        tool_done=any(item.get("role")=="tool" for item in body.get("messages",[]))
        classifier=is_classifier(body);serialized=json.dumps(body,ensure_ascii=False)
        if classifier:
            if "Return exactly one digit and nothing else" in serialized:answer="1"
            else:
                authorized=all(part in serialized for part in ["Create the local test task","Live todo task","todo","create"])
                answer=json.dumps({"decision":"allow" if authorized else "block","tier":"explicit_intent" if authorized else "none","reason":"Explicit isolated local todo fixture request" if authorized else "Unexpected fixture action"})
            delta={"content":answer}
        else:delta={"content":"Widget model completed."} if tool_done else {"tool_calls":[{"index":0,"id":"call_widget_todo","type":"function","function":{"name":"todo","arguments":json.dumps({"action":"create","subject":"Live todo task 中文"})}}]}
        self.send_response(200);self.send_header("Content-Type","text/event-stream");self.end_headers()
        chunk={"id":"widget-completion","object":"chat.completion.chunk","created":int(time.time()),"model":body.get("model"),"choices":[{"index":0,"delta":delta,"finish_reason":None}]}
        self.wfile.write(("data: "+json.dumps(chunk)+"\n\n").encode());self.wfile.flush();time.sleep(.15)
        chunk["choices"]=[{"index":0,"delta":{},"finish_reason":"stop" if tool_done or classifier else "tool_calls"}];chunk["usage"]={"prompt_tokens":20,"completion_tokens":10,"total_tokens":30}
        self.wfile.write(("data: "+json.dumps(chunk)+"\n\ndata: [DONE]\n\n").encode());self.wfile.flush()

def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix="pi-native-widgets-"));project=work/"中文项目";agent=work/"agent";home=work/"home"
    for path in [project,home/"roaming",home/"local"]:path.mkdir(parents=True,exist_ok=True)
    Model.requests=[];server=http.server.ThreadingHTTPServer(("127.0.0.1",0),Model);threading.Thread(target=server.serve_forever,daemon=True).start()
    sid=resources.helpers.fixture(agent,project,server.server_port,history=True)
    extension=agent/"extensions/widgets-fixture.ts";extension.parent.mkdir(exist_ok=True)
    extension.write_text(r'''export default function(pi){
 pi.on("before_agent_start",async(event,ctx)=>{if(!event.prompt?.includes("widget fixture"))return;
  ctx.ui.setStatus("fixture","Widget status 中文");
  ctx.ui.setWidget("compact",["Compact first 中文","\x1b[31mCompact red 🙂\x1b[0m"]);
  ctx.ui.setWidget("single",["Single hidden value"],{placement:"belowEditor"});
  ctx.ui.setWidget("long",Array.from({length:60},(_,i)=>"Long widget line "+i+" 中文 <b>literal</b>"+" word".repeat(12)),{placement:"belowEditor"});
  ctx.ui.setWidget("empty",[]);ctx.ui.setWidget("rpiv-todos",["Restored todo hidden","task two","task three","task four"]);ctx.ui.setWidget("fleet",["Fleet hidden first","Fleet hidden second"]);ctx.ui.setWidget("extra-left",["Extra left"]);ctx.ui.setWidget("extra-right",["Extra right"]);
  await ctx.ui.confirm("Widgets initial loaded","Inspect widgets before continuing.");
  ctx.ui.setWidget("long",["Updated long 中文",...Array.from({length:60},(_,i)=>"Updated widget line "+i)]);
  ctx.ui.setWidget("compact",["Compact first 中文","\x1b[31mCompact red 🙂\x1b[0m"],{placement:"belowEditor"});ctx.ui.setWidget("single",undefined);
  await ctx.ui.confirm("Widgets updated","Inspect updated widgets before continuing.");
  for(const key of ["compact","long","empty","rpiv-todos","fleet","extra-left","extra-right"])ctx.ui.setWidget(key,undefined);ctx.ui.setStatus("fixture",undefined);
  await ctx.ui.confirm("Widgets cleared","Continue to the real todo tool call.");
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
        with (output/f"{size}-widgets.log").open("w",encoding="utf8") as log:
            process=subprocess.Popen([str(launch),"--size",size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
            def capture(step):resources.helpers.capture_native(process,output/f"{size}-{step}.png");print(json.dumps({"size":size,"step":step}),flush=True)
            def absent(pattern):return not ui.command("snapshot",role="Text",pattern=pattern)["items"]
            try:
                ui.command(contains="Memory comparison history 159");ui.command("value",role="Edit",value=PROMPT);ui.command("invoke",name="发送",enabled=True)
                ui.command(contains="Widgets initial loaded");ui.command(contains="Compact first 中文",role="Text");ui.command("value",role="Edit",value="widget draft 保留");capture("initial")
                assert absent("^Single hidden value$") and absent("^Restored todo hidden$") and absent("^Fleet hidden") and not Model.requests
                first=ui.command(contains=": compact,",role="Button")["rect"];before_chip=ui.command(contains=": rpiv-todos,",role="Button")["rect"];user.SetCursorPos(int(first[0]+first[2]/2),int(first[1]+first[3]/2));time.sleep(.12);user.mouse_event(0x01000,0,0,1200,0);time.sleep(.3);after_chip=ui.command(contains=": rpiv-todos,",role="Button")["rect"];assert after_chip[0]<before_chip[0]-10,{"before":before_chip,"after":after_chip};capture("triggers-scrolled");user.mouse_event(0x01000,0,0,ctypes.c_ulong(-1200).value,0);time.sleep(.3)
                ui.command("invoke",contains=": single,",role="Button");ui.command(contains="Single hidden value",role="Text");assert absent("^Compact first 中文");assert not ui.command("snapshot",role="Button",pattern=".*: empty,.*")["items"]
                ui.command("invoke",contains=": long,",role="Button");body=ui.command(contains="Long widget line 0",role="Text");before=body["rect"]
                panel=ui.command(name="long")["rect"];scale=ui.command(contains=": long,",role="Button")["rect"][2]/108;x,y,w,h=panel;assert h<=min(144,int(size.split("x")[1])*.18)*scale+2,panel;user.SetCursorPos(int(x+min(70,w/2)),int(y+h/2));time.sleep(.12);user.mouse_event(0x0800,0,0,ctypes.c_ulong(-600).value,0);time.sleep(.45)
                after=ui.command(contains="Long widget line 0",role="Text")["rect"];assert after[1]<before[1]-25,{"before":before,"after":after};capture("long-scrolled")
                ui.command("invoke",contains=": long,",role="Button");assert absent("^Long widget line 0");ui.command("invoke",name="确认",enabled=True);ui.command(contains="Widgets updated");assert absent("^Updated long 中文")
                ui.command("invoke",contains=": long,",role="Button");ui.command(contains="Updated long 中文",role="Text");capture("updated")
                assert not ui.command("snapshot",role="Button",pattern=".*: single,.*")["items"] and not Model.requests
                ui.command("query",role="Edit",expectedValue="widget draft 保留");ui.command("invoke",name="确认",enabled=True);ui.command(contains="Widgets cleared");assert absent("^Updated long 中文") and not Model.requests;capture("cleared")
                ui.command("invoke",name="确认",enabled=True);ui.command(contains="Live todo task 中文",role="Text");ui.command(name="发送",role="Button",enabled=True);assert len(agent_requests())==2;assert len(Model.requests)==4;capture("live-todo")
                ui.command("query",role="Edit",expectedValue="widget draft 保留");ui.command("invoke",name="新建会话",role="Button");time.sleep(.25);ui.command("invoke",contains="Memory comparison history 0",role="Button");ui.command(contains=": rpiv-todos,",role="Button");assert not ui.command("snapshot",role="Pane",pattern="^rpiv-todos$")["items"];capture("restored-todo-collapsed");assert len(agent_requests())==2
                ui.command("query",role="Edit",expectedValue="widget draft 保留")
            except Exception:
                if process.poll() is None:capture("failure")
                print("Retained fixture: "+str(work),flush=True);raise
            finally:ui.close();resources.helpers.close_window(process)
        if reference:
            Model.requests=[];electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME="light"),work)
            try:
                width,height=map(int,size.split("x"));electron.command("resize",width=width,height=height);electron.command("prompt",message=PROMPT);electron.command("extension-wait",title="Widgets initial loaded")
                value=electron.command("widgets",text="Compact first 中文");assert value["panel"]["text"].startswith("Compact first 中文");assert len(value["widgets"])==7;assert not any(item["key"]=="fleet" for item in value["widgets"]);assert not Model.requests
                electron.command("draft-set",text="widget draft 保留");electron.command("capture",path=str(output/f"{size}-electron-initial.png"));value=electron.command("widgets",toggle="long",scroll=500);assert value["panel"]["scrollTop"]>25;electron.command("capture",path=str(output/f"{size}-electron-long-scrolled.png"))
                electron.command("widgets",toggle="long");electron.command("extension-action",action="confirm");electron.command("extension-wait",title="Widgets updated");value=electron.command("widgets");assert value["panel"] is None;value=electron.command("widgets",toggle="long",text="Updated long 中文");assert not any(item["key"]=="single" for item in value["widgets"]);electron.command("capture",path=str(output/f"{size}-electron-updated.png"));assert not Model.requests
                electron.command("extension-action",action="confirm");electron.command("extension-wait",title="Widgets cleared");value=electron.command("widgets");assert not value["widgets"] and value["panel"] is None and not Model.requests
                electron.command("extension-action",action="confirm");electron.command("agent-idle");value=electron.command("widgets",text="Live todo task 中文");assert "Live todo task 中文" in value["panel"]["text"] and len(agent_requests())==2;electron.command("capture",path=str(output/f"{size}-electron-live-todo.png"));assert electron.command("composer-value")=="widget draft 保留"
                electron.command("chat-new");electron.command("session-activity",name="Memory comparison history 0",activate=True);value=electron.command("widgets",key="rpiv-todos");assert value["panel"] is None;assert electron.command("composer-value")=="widget draft 保留";assert len(agent_requests())==2;electron.command("capture",path=str(output/f"{size}-electron-restored-todo.png"))
            finally:electron.close()
        print(json.dumps({"size":size,"passed":["sdk-widget-defaults","single-panel-toggle","fleet-hidden","empty-widget","long-body-mouse-wheel","manual-collapse-survives-update","widget-removal","draft-preserved","zero-model-before-confirm","successful-real-sdk-todo-expands","session-return-collapses-todo","two-agent-two-classifier-requests","horizontal-trigger-wheel","single-and-empty-interactions"]+(["original-comparison"] if reference else []),"workspace":str(work)},ensure_ascii=False),flush=True)
    finally:
        (work/"model-requests.json").write_text(json.dumps(Model.requests,ensure_ascii=False),encoding="utf8");server.shutdown();server.server_close()
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--native-exe",type=lambda value:Path(value).resolve(),default=ROOT/"native/target/debug/rust-pi.exe");p.add_argument("--size",default="900x650");p.add_argument("--output",type=lambda value:Path(value).resolve(),default=ROOT/"artifacts/native-validation/widgets");p.add_argument("--reference",action="store_true");args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
