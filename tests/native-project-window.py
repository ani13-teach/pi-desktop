import argparse,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time,uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('project_helpers',ROOT/'tests/native-status-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-projects-'));agent=work/'agent';home=work/'home';projects=[work/f'项目-{i}'for i in range(10)]
    for path in [*projects,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    nested=projects[0]/'子目录 中文';nested.mkdir();(nested/'empty').mkdir();(projects[0]/'tracked.txt').write_text('project file fixture 中文',encoding='utf8')
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,projects[0],server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl';source=[json.loads(line)for line in history.read_text().splitlines()][:2]
    for i,project in enumerate(projects):
        rows=json.loads(json.dumps(source));rows[0]['cwd']=str(project);rows[0]['id']=sid if i==0 else str(uuid.uuid4());rows.append({'type':'message','id':f'user-{i}','parentId':rows[-1]['id'],'timestamp':'2026-01-01T00:00:00.000Z','message':{'role':'user','content':f'Project conversation {i}','timestamp':1000}});(history if i==0 else history.parent/f'project-{i}.jsonl').write_text(''.join(json.dumps(row)+'\n'for row in rows),encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','unknownProjectFixture':{'keep':42},'soundEnabled':False}),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper()for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(projects[0]),PI_NATIVE_SESSION=sid)
    reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,work/dll.name)
    with(output/f'{size}-projects.log').open('w',encoding='utf8')as log:
        process=subprocess.Popen([str(launch),'--size',size],cwd=projects[0],env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
        def shot(step):
            image=output/f"{size}-{step}.png";resources.helpers.capture_native(process,image)
            if step=="directory-open":
                from PIL import Image
                with Image.open(image)as im:
                    scale=im.width/int(size.split("x")[0]);pixel=im.getpixel((round(20*scale),round(220*scale)))[:3];assert max(pixel)<200,("Project menu painted above directory dialog",pixel)
            print(json.dumps({"step":step}),flush=True)
        def draft(value):ui.command('value',role='Edit',name='消息',value=value);ui.command('query',role='Edit',name='消息',expectedValue=value)
        def menu():ui.command('invoke',role='Button',name='选择项目…');ui.command(role='Edit',name='筛选项目…')
        def filter_project(index):
            ui.command("value",role="Edit",name="筛选项目…",value=str(projects[index]));end=time.monotonic()+10
            while time.monotonic()<end:
                rows=ui.command("snapshot",role="Button",pattern="项目-[0-9]+$")["items"]
                if len(rows)==1 and rows[0]["name"]==str(projects[index]):return
                time.sleep(.05)
            raise AssertionError(rows)
        def choose(index):
            menu();filter_project(index);ui.command("invoke",role="Button",name=str(projects[index]));ui.command("query",role="Text",name=str(projects[index]))
        def path(value):ui.command('value',role='Edit',name='目录路径',value=str(value));ui.command('query',role='Edit',name='目录路径',expectedValue=str(value))
        def native_default():
            menu();ui.command('invoke',role='Button',name='使用默认目录');end=time.monotonic()+15
            while time.monotonic()<end:
                paths=list(home.glob('pi-cwd-*'))
                if paths:break
                time.sleep(.05)
            assert len(paths)==1,paths;ui.command(role='Text',name=str(paths[0]).replace(str(home),'~',1));ui.command('query',role='Edit',name='消息',expectedValue='');shot('default-selected');menu();ui.command('invoke',role='Button',name='自定义路径…');ui.command('query',role='Edit',name='目录路径',expectedValue=str(nested));ui.command('invoke',role='Button',name='取消');ui.command(role='Edit',name='消息')
        try:
            ui.command(role='Text',name='Project conversation 0');ui.command('invoke',role='Button',name='tracked.txt');ui.command(role='TabItem',contains='tracked.txt');draft('alpha draft 中文');menu();shot('projects-menu');filter_project(1);assert not ui.command('snapshot',role='Button',pattern='项目-[02-9]$')['items'];shot('filtered');ui.command('invoke',role='Button',name=str(projects[1]));ui.command('query',role='Text',name=str(projects[1]));ui.command('query',role='Edit',name='消息',expectedValue='');assert not ui.command('snapshot',role='TabItem',pattern=r'tracked.txt$')['items'];ui.command('invoke',role='Button',name='Project conversation 1');ui.command(role='Text',name='Project conversation 1');draft('beta draft 中文');choose(0);ui.command(role='Text',name='Project conversation 0');ui.command('query',role='Edit',name='消息',expectedValue='alpha draft 中文');choose(1);ui.command(role='Text',name='Project conversation 1');ui.command('query',role='Edit',name='消息',expectedValue='beta draft 中文');shot('workspace-restored')
            menu();ui.command('invoke',role='Button',name='自定义路径…');ui.command(role='Window',name='选择目录');ui.command('query',role='Edit',name='目录路径',expectedValue='');ui.command(role='Button',name='C:\\');ui.command(role='Button',name='选择此文件夹',enabled=False);shot('directory-open');path(nested);ui.command(role='Button',name='选择此文件夹',enabled=False);ui.command('invoke',role='Button',name='转到',enabled=True);ui.command('query',role='Edit',name='目录路径',expectedValue=str(nested));ui.command(role='Button',name=str(nested/'empty'));ui.command(role='Button',name='选择此文件夹',enabled=True);shot('directory-navigated');ui.command('invoke',role='Button',name='转到上级目录');ui.command('query',role='Edit',name='目录路径',expectedValue=str(projects[0]));ui.command(role='Button',name=str(nested));path('C:\\');ui.command('invoke',role='Button',name='转到',enabled=True);ui.command('query',role='Edit',name='目录路径',expectedValue='C:\\');ui.command(role='Button',name='选择此文件夹',enabled=True);ui.command('invoke',role='Button',name='转到上级目录');ui.command('query',role='Edit',name='目录路径',expectedValue='');ui.command(role='Button',name='C:\\');ui.command(role='Button',name='选择此文件夹',enabled=False);shot('drives');path(work/'missing');ui.command('invoke',role='Button',name='转到',enabled=True);ui.command(contains='操作未完成');ui.command(role='Button',name='选择此文件夹',enabled=False);shot('invalid-path');path(nested);ui.command('invoke',role='Button',name='转到',enabled=True);ui.command(role='Button',name='选择此文件夹',enabled=True);ui.command('invoke',role='Button',name='选择此文件夹',enabled=True);ui.command(role='Text',name=str(nested));ui.command('query',role='Edit',name='消息',expectedValue='');shot('custom-selected');native_default();assert not model.requests
        except Exception:shot('failure');print('Retained fixture: '+str(work),flush=True);raise
        finally:ui.close();resources.helpers.close_window(process)
    saved=json.loads((agent/'native-ui.json').read_text(encoding='utf8'));assert saved['unknownProjectFixture']=={'keep':42};assert saved['workspaces']['lastCustom']==str(nested);assert len(saved['workspaces']['lastOpen'])>=2;print(json.dumps({'size':size,'passed':['ten-project-filter','workspace-session-restore','workspace-draft-isolation','custom-directory-modal','typed-path-needs-open','browse-parent','drive-roots','invalid-path-keeps-input','custom-select','default-directory','last-custom-survives-default','unknown-preferences-kept','workspace-memory-saved','zero-model'],'fixture':str(work)},ensure_ascii=False),flush=True)
    with(output/f'{size}-projects-restart.log').open('w',encoding='utf8')as log:
        process=subprocess.Popen([str(launch),'--size',size],cwd=projects[0],env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
        try:
            ui.command(role='Text',name='Project conversation 0');choose(1);ui.command(role='Text',name='Project conversation 1');ui.command('query',role='Edit',name='消息',expectedValue='');shot('remembered-after-restart');menu();ui.command('invoke',role='Button',name='自定义路径…');ui.command('query',role='Edit',name='目录路径',expectedValue=str(nested));shot('custom-after-restart');ui.command('invoke',role='Button',name='取消');ui.command('invoke',role='Button',name='新建会话');ui.command('query',role='Edit',name='消息',expectedValue='');draft('parked fresh after restart 中文');choose(0);ui.command(role='Text',name='Project conversation 0');(history.parent/'project-1.jsonl').rename(history.parent/'project-1.parked');time.sleep(31);menu();ui.command('invoke',role='Button',name='自定义路径…');path(projects[1]);ui.command('invoke',role='Button',name='转到',enabled=True);ui.command(role='Button',name='选择此文件夹',enabled=True);ui.command('invoke',role='Button',name='选择此文件夹',enabled=True);ui.command(role='Text',name=str(projects[1]));end=time.monotonic()+15
            while time.monotonic()<end:
                memory=json.loads((agent/'native-ui.json').read_text(encoding='utf8'))['workspaces']['lastOpen']
                if not any('项目-1' in key for key in memory):break
                time.sleep(.1)
            else:raise AssertionError(memory)
            ui.command('query',role='Edit',name='消息',expectedValue='parked fresh after restart 中文');assert not ui.command('snapshot',role='Text',pattern='^Project conversation 1$')['items'];shot('removed-session-forgotten');assert not model.requests
        except Exception:shot('restart-failure');raise
        finally:ui.close();resources.helpers.close_window(process)
    if reference:
        ref_home=work/"reference-home"
        for path in[ref_home/"roaming",ref_home/"local"]:path.mkdir(parents=True,exist_ok=True)
        electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),HOME=str(ref_home),USERPROFILE=str(ref_home),APPDATA=str(ref_home/"roaming"),LOCALAPPDATA=str(ref_home/"local"),PI_COMPARE_THEME="light"),work)
        def pr(action,**kwargs):return electron.command("project",action=action,**kwargs)
        def capture(step):electron.command("capture",path=str(output/f"{size}-electron-{step}.png"))
        def ref_choose(i):pr("open");pr("filter",text=str(projects[i]));pr("choose",text=str(projects[i]));pr("query",cwd=str(projects[i]))
        try:
            width,height=map(int,size.split("x"));electron.command("resize",width=width,height=height);electron.command("session-activity",name="Project conversation 0",state="quiet",activate=True);electron.command("file-open",path=str(projects[0]/"tracked.txt"));electron.command("draft-set",text="alpha draft 中文");pr("open");state=pr("query");assert len([b for b in state["buttons"]if b["title"]])==10;capture("projects-menu");pr("filter",text=str(projects[1]));state=pr("query");assert [b["title"]for b in state["buttons"]if b["title"]]==[str(projects[1])];capture("filtered");pr("choose",text=str(projects[1]));state=pr("query",cwd=str(projects[1]),draft="");assert str(projects[0]/"tracked.txt").replace("\\","/")not in[p.replace("\\","/")for p in state["fileTabs"]];electron.command("session-activity",name="Project conversation 1",state="quiet",activate=True);electron.command("draft-set",text="beta draft 中文");ref_choose(0);pr("query",draft="alpha draft 中文",contains="Project conversation 0");ref_choose(1);pr("query",draft="beta draft 中文",contains="Project conversation 1");capture("workspace-restored")
            pr("open");pr("custom",text="自定义路径…");pr("query",directory=True);capture("directory-open");pr("path",text=str(nested));state=pr("query",path=str(nested));assert next(b for b in state["directory"]["buttons"]if b["text"]=="选择此文件夹")["disabled"];pr("directory-go",text="转到");pr("query",contains="empty");capture("directory-navigated");pr("directory-parent",text="转到上级目录");pr("query",path=str(projects[0]));pr("path",text="C:\\");pr("directory-go",text="转到");pr("query",path="C:\\");pr("directory-parent",text="转到上级目录");state=pr("query",path="");assert next(b for b in state["directory"]["buttons"]if b["text"]=="选择此文件夹")["disabled"];capture("drives");pr("path",text=str(work/"missing"));pr("directory-go",text="转到");pr("query",contains="操作未完成");capture("invalid-path");pr("path",text=str(nested));pr("directory-go",text="转到");pr("query",contains="empty");pr("directory-select",text="选择此文件夹");pr("query",cwd=str(nested),draft="",directory=False);capture("custom-selected");pr("open");pr("default",text="使用默认目录");end=time.monotonic()+15
            while time.monotonic()<end:
                paths=list(ref_home.glob("pi-cwd-*"))
                if paths:break
                time.sleep(.05)
            assert len(paths)==1,paths;pr("query",cwd=str(paths[0]),draft="");capture("default-selected");pr("open");pr("custom",text="自定义路径…");pr("query",path=str(nested));pr("directory-cancel",text="取消");pr("query",directory=False);assert not model.requests;print(json.dumps({"size":size,"reference":"passed","requests":len(model.requests)}),flush=True)
        except Exception:
            print(json.dumps(pr("query"),ensure_ascii=False),flush=True);capture("failure");raise
        finally:electron.close()
        electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),HOME=str(ref_home),USERPROFILE=str(ref_home),APPDATA=str(ref_home/"roaming"),LOCALAPPDATA=str(ref_home/"local"),PI_COMPARE_THEME="light"),work)
        try:
            electron.command("resize",width=width,height=height);electron.command("session-activity",name="Project conversation 0",state="quiet",activate=True);ref_choose(1);pr("query",draft="",contains="Project conversation 1");capture("remembered-after-restart");pr("open");pr("custom",text="自定义路径…");pr("query",path=str(nested));capture("custom-after-restart");pr("directory-cancel",text="取消");electron.command("chat-new");electron.command("draft-set",text="parked fresh after restart 中文");ref_choose(0);pr("query",contains="Project conversation 0");(reference_agent/"sessions/memory-fixture/project-1.jsonl").rename(reference_agent/"sessions/memory-fixture/project-1.parked");time.sleep(31);pr("open");pr("custom",text="自定义路径…");pr("path",text=str(projects[1]));pr("directory-go",text="转到");pr("query",path=str(projects[1]));pr("directory-select",text="选择此文件夹");pr("query",cwd=str(projects[1]),draft="parked fresh after restart 中文");end=time.monotonic()+15
            while time.monotonic()<end:
                state=pr("query")
                if not any("项目-1"in key for key in state["workspaceMemory"]):break
                time.sleep(.1)
            else:raise AssertionError(state)
            capture("removed-session-forgotten");assert not model.requests;print(json.dumps({"size":size,"referenceRestart":"passed","removedSession":"forgotten","requests":len(model.requests)}),flush=True)
        finally:electron.close()
    server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/projects');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference)
