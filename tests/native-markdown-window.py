import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("markdown_helpers",ROOT/"tests/native-written-file-window.py");helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
DOC=r"""---
title: HIDDEN_FRONTMATTER
---
MARKDOWN_BEGIN 中文

Inline $x^2 + y^2 = z^2$ and text.

\[\frac{1}{2} + \sqrt{x}\]

$$\int_0^1 x^2 \,dx = \frac{1}{3}$$

`echo $HOME` and $12.50 stays text.

```yaml
---
title: VISIBLE_CODE
---
```

MARKDOWN_END
"""
def run(binary,output,size,reference,scenario="math",theme="light"):
 work=Path(tempfile.mkdtemp(prefix="pi-native-markdown-"));project,agent,home=work/"中文项目",work/"agent",work/"home"
 for path in [project,home/"roaming",home/"local",home/"Desktop",home/"Documents",home/"Downloads"]:path.mkdir(parents=True,exist_ok=True)
 from PIL import Image,ImageDraw
 picture=project/"图 #1.png";image=Image.new("RGB",(320,100),"#3265dd");draw=ImageDraw.Draw(image);draw.rectangle((10,10,160,90),fill="#f0b450");draw.ellipse((190,15,260,85),fill="#6de4bd");image.save(picture);shutil.copy2(picture,project/"actual%20file.png")
 class Model(resources.helpers.MockModel):
  image_gets=[]
  def do_GET(self):
   self.image_gets.append(self.path)
   if self.path=="/picture.png":
    data=picture.read_bytes();self.send_response(200);self.send_header("Content-Type","image/png");self.send_header("Content-Length",str(len(data)));self.end_headers();self.wfile.write(data)
   else:self.send_response(404);self.end_headers()
 model=Model;model.requests=[];server=http.server.ThreadingHTTPServer(("127.0.0.1",0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=helpers.configure(agent,project,server.server_port,theme);history=agent/"sessions/memory-fixture/history.jsonl";rows=[json.loads(line) for line in history.read_text(encoding="utf8").splitlines()];rows=rows[:3]+rows[-1:];rows[-1]["parentId"]=rows[-2]["id"];doc=DOC if scenario=="math" else (f"MARKDOWN_BEGIN\n\n![local](./图%20%231.png)\n\n![percent](./actual%2520file.png)\n\n![external](http://127.0.0.1:{server.server_port}/picture.png)\n\n![missing](http://127.0.0.1:{server.server_port}/missing)\n\nMARKDOWN_END" if scenario=="images" else "LARGE_BEGIN\n"+"large 中文🙂 line\n"*20000+"LARGE_END");rows[-1]["message"]["content"]=[{"type":"text","text":doc}];history.write_text("".join(json.dumps(row)+"\n" for row in rows),encoding="utf8");reference_agent=work/"reference-agent";shutil.copytree(agent,reference_agent)
 env=dict(os.environ)
 for key in list(env):
  if key.upper().startswith(("PI_","XDG_","WEBVIEW2_")) or any(word in key.upper() for word in ["API_KEY","TOKEN","SECRET","PASSWORD","CREDENTIAL","ELECTRON_RUN_AS_NODE"]):env.pop(key,None)
 env.pop("NODE_OPTIONS",None);env.pop("NODE_PATH",None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/"roaming"),LOCALAPPDATA=str(home/"local"),PI_CODING_AGENT_DIR=str(agent),PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid,PI_OFFLINE="1",PI_TELEMETRY="0")
 launch=binary
 if binary in [ROOT/"native/target/debug/rust-pi.exe",ROOT/"native/target/release/rust-pi.exe"]:
  env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(["where.exe","node"],text=True).splitlines()[0]);launch=work/"rust-pi.exe";shutil.copy2(binary,launch)
  for dll in binary.parent.glob("*.dll"):shutil.copy2(dll,work/dll.name)
 try:
  with (output/f"{size}-markdown.log").open("w",encoding="utf8") as log:
   process=subprocess.Popen([str(launch),"--size",size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.helpers.NativeUi(process)
   try:
    ui.command(contains="消息内容过大" if scenario=="large" else "MARKDOWN_END");ui.command("value",role="Edit",name="消息",value="markdown draft 中文");time.sleep(3)
    if scenario=="large":
     ui.command("invoke",role="Button",contains="消息内容过大");area=ui.command(name="Message content")["rect"];print(json.dumps({"rawViewport":area}),flush=True);u=ctypes.windll.user32;u.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4));u.SetCursorPos(round(area[0]+area[2]/2),round(area[1]+area[3]/2));time.sleep(.1)
     for _ in range(65):u.mouse_event(0x0800,0,0,-120*200,0);time.sleep(.08)
     time.sleep(1.0);visible=ui.command("visible-text",name="Message content");(output/f"{size}-raw-visible.json").write_text(json.dumps(visible,ensure_ascii=False,indent=2),encoding="utf8")
    snapshot=ui.command("snapshot",pattern="MARKDOWN|HIDDEN_FRONTMATTER|VISIBLE_CODE|Inline|HOME|12.50|local|percent|external|missing|LARGE|large 中文")["items"]
    if scenario=="math":
     assert not any("HIDDEN_FRONTMATTER" in row["name"] for row in snapshot),snapshot;assert any("VISIBLE_CODE" in row["name"] for row in snapshot),snapshot
     helpers.pointer(ui.command(role="Button",name="复制",maxHeight=30)["rect"]);ui.command(role="Button",name="已复制",maxHeight=30);clipboard=subprocess.check_output(["powershell.exe","-NoProfile","-Command","[Console]::OutputEncoding=[Text.UTF8Encoding]::new();Get-Clipboard -Raw"],encoding="utf8").strip();assert clipboard.replace("\r\n","\n")=="---\ntitle: VISIBLE_CODE\n---",clipboard;time.sleep(1.7);ui.command(role="Button",name="复制")
    if scenario=="images":
     for name in ["local","percent"]:
      found=[row for row in snapshot if row["name"]==name and row["role"]=="ControlType.Image"];assert len(found)==1 and found[0]["rect"][2]>300,found
    resources.helpers.capture_native(process,output/f"{size}-markdown.png");(output/f"{size}-outline.json").write_text(json.dumps(snapshot,ensure_ascii=False,indent=2),encoding="utf8");assert not model.requests
   except Exception:
    resources.helpers.capture_native(process,output/f"{size}-failure.png");print("Retained fixture: "+str(work),flush=True);raise
   finally:ui.close();resources.helpers.close_window(process)
  if reference:
   electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME=theme),work)
   try:
    width,height=map(int,size.split("x"));electron.command("resize",width=width,height=height);state=electron.command("markdown-query",scenario=scenario)
    if scenario=="math":
     assert "HIDDEN_FRONTMATTER" not in state["text"] and "VISIBLE_CODE" in state["text"],state;assert state["math"]>=3,state;assert state["mathMLHidden"],state
    if scenario=="images":assert len([image for image in state["images"] if image["width"]==320])==2,state
    if scenario=="large":assert state["rawLength"]==len(doc.encode("utf-16-le"))//2 and state["rawEnd"]=="LARGE_END",state
    electron.command("capture",path=str(output/f"{size}-electron-markdown.png"));(output/f"{size}-electron.json").write_text(json.dumps(state,ensure_ascii=False,indent=2),encoding="utf8");assert not model.requests
   finally:electron.close()
  assert not model.image_gets,model.image_gets
  print(json.dumps({"size":size,"scenario":scenario,"theme":theme,"reference":reference,"requests":len(model.requests),"fixture":str(work)},ensure_ascii=False),flush=True)
 finally:server.shutdown();server.server_close()
if __name__=="__main__":
 p=argparse.ArgumentParser();p.add_argument("--native-exe",type=lambda v:Path(v).resolve(),default=ROOT/"native/target/debug/rust-pi.exe");p.add_argument("--size",default="900x650");p.add_argument("--reference",action="store_true");p.add_argument("--scenario",choices=["math","images","large"],default="math");p.add_argument("--theme",choices=["light","dark"],default="light");p.add_argument("--output",type=lambda v:Path(v).resolve(),default=ROOT/"artifacts/native-validation/markdown");a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference,a.scenario,a.theme)
