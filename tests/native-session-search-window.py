import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time,uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('search_helpers',ROOT/'tests/native-status-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference,limits=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-session-search-'));project,other,agent,home=work/'中文项目',work/'其他项目',work/'agent',work/'home'
    for path in[project,other,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl';rows=[json.loads(line)for line in history.read_text(encoding='utf8').splitlines()]
    for row in rows:
        if row['type']=='message':
            index=int(row['id'].split('-')[-1]);row['message']['content']=[{'type':'text','text':f'History message {index}.\n\n'+('Stable history paragraph 中文。\n'*3)}]
            if index==24:row['message']['content'][0]['text']='USER_NEEDLE 中文用户命中。'
            if index==31:row['message']['content']=[{'type':'text','text':'ASSISTANT_NEEDLE 中文助手过程命中。'},{'type':'toolCall','id':'tool-call','name':'read','arguments':{'path':'fixture.txt'}}]
    if limits:
        rows.insert(20,{'type':'message','id':'orphan-search-entry','parentId':'entry-10','timestamp':'2026-01-01T00:00:00.000Z','message':{'role':'user','content':'BRANCH_NEEDLE 另一分支命中。','timestamp':1767225600000}})
        for index in range(31):
            data=json.loads(json.dumps(rows[:2]));data[0]['id']=str(uuid.uuid4());data.append({'type':'message','id':'truncated-entry','parentId':'model','timestamp':'2026-01-01T00:00:00.000Z','message':{'role':'user','content':f'TRUNCATED_NEEDLE result {index}','timestamp':1767225600000}});(history.parent/f'truncated-{index}.jsonl').write_text(''.join(json.dumps(row)+'\n'for row in data),encoding='utf8')
    history.write_text(''.join(json.dumps(row)+'\n'for row in rows),encoding='utf8');child=json.loads(json.dumps(rows[:2]));child[0]['id']=str(uuid.uuid4());child[0]['cwd']=str(other);child.append({'type':'message','id':'other-entry','parentId':'model','timestamp':'2026-01-01T00:00:00.000Z','message':{'role':'user','content':'CROSS_NEEDLE 其他项目正文。','timestamp':1767225600000}});(history.parent/'other.jsonl').write_text(''.join(json.dumps(row)+'\n'for row in child),encoding='utf8');(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_'))or any(word in key.upper()for word in['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in[ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    user=ctypes.windll.user32;user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
    def escape():user.keybd_event(0x1B,0,0,0);user.keybd_event(0x1B,0,2,0)
    with(output/f'{size}-search.log').open('w',encoding='utf8')as log:
        process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process);user.SetCursorPos(60,40)
        def shot(step):time.sleep(.3);resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'step':step}),flush=True)
        def search(query):ui.command('value',role='Edit',name='搜索所有对话...',value=query);ui.command(name='1 个匹配的对话');ui.command(role='Button',contains=query)
        def visible(query):
            end=time.monotonic()+15
            while time.monotonic()<end:
                viewport=ui.command(name='Chat messages')['rect'];items=ui.command('snapshot',role='Text',pattern='^'+query,bounds=viewport)['items']
                if items:return items
                time.sleep(.1)
            raise AssertionError({'query':query,'viewport':viewport,'items':items})
        def assert_highlight():
            from PIL import Image,ImageChops
            with Image.open(output/f"{size}-user-located.png")as before,Image.open(output/f"{size}-highlight-expired.png")as after:
                scale=before.width/int(size.split("x")[0]);box=(int(263*scale),int(36*scale),int(270*scale),int(520*scale));difference=ImageChops.difference(before.convert("RGB").crop(box),after.convert("RGB").crop(box));assert sum(max(pixel)>5 for pixel in difference.get_flattened_data())>100,"Search highlight did not visibly expire"
        def extra_native():
            if not limits:return
            search('BRANCH_NEEDLE');ui.command('invoke',role='Button',contains='BRANCH_NEEDLE');visible('ASSISTANT_NEEDLE');time.sleep(.7);assert not ui.command('snapshot',role='Text',pattern='^BRANCH_NEEDLE',bounds=ui.command(name='Chat messages')['rect'])['items'];shot('other-branch-not-jumped');ui.command('value',role='Edit',name='搜索所有对话...',value='TRUNCATED_NEEDLE');ui.command(name='30 个匹配的对话');ui.command(name='已达到搜索上限，结果可能不完整。');shot('truncated-results')
        try:
            ui.command(role='Text',name='History message 159.');ui.command('value',role='Edit',name='消息',value='search draft 中文');ui.command('invoke',role='Button',name='搜索会话');search('USER_NEEDLE');shot('user-results');ui.command('invoke',role='Button',contains='USER_NEEDLE');visible('USER_NEEDLE');ui.command('query',role='Edit',name='消息',expectedValue='search draft 中文');shot('user-located');time.sleep(2.7);shot('highlight-expired');assert_highlight();search('ASSISTANT_NEEDLE');ui.command('invoke',role='Button',contains='ASSISTANT_NEEDLE');visible('ASSISTANT_NEEDLE');shot('assistant-process-located');extra_native();search('CROSS_NEEDLE');shot('cross-results');ui.command('invoke',role='Button',contains='CROSS_NEEDLE');visible('CROSS_NEEDLE');ui.command('query',role='Edit',name='消息',expectedValue='');ui.command(role='Text',name=str(other));shot('cross-project-located');ui.command('invoke',role='Button',name='清除搜索');ui.command('query',role='Edit',name='搜索所有对话...',expectedValue='');ui.command('value',role='Edit',name='搜索所有对话...',value='__NO_RESULTS__');ui.command(contains='没有匹配的对话');shot('no-results');ui.command('focus',role='Edit',name='搜索所有对话...');resources.helpers.position_native_window(process);escape();ui.command('query',role='Edit',name='搜索所有对话...',expectedValue='');ui.command(role='Button',contains='CROSS_NEEDLE');shot('escape-cleared');assert not model.requests
        except Exception:shot('failure');print('Retained fixture: '+str(work),flush=True);raise
        finally:ui.close();resources.helpers.close_window(process)
    if reference:
        electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME="light"),work)
        def se(action,**kwargs):return electron.command("session-search",action=action,**kwargs)
        def capture(step):electron.command("capture",path=str(output/f"{size}-electron-{step}.png"))
        def extra_reference():
            if not limits:return
            se("input",text="BRANCH_NEEDLE");se("choose",text="BRANCH_NEEDLE",entry="entry-31");capture("other-branch-not-jumped");se("input",text="TRUNCATED_NEEDLE");se("query",contains="已达到搜索上限，结果可能不完整。");capture("truncated-results")
        try:
            width,height=map(int,size.split("x"));electron.command("resize",width=width,height=height);electron.command("draft-set",text="search draft 中文");se("open");se("input",text="USER_NEEDLE");se("query",contains="USER_NEEDLE");capture("user-results");se("choose",text="USER_NEEDLE",entry="entry-24",draft="search draft 中文");capture("user-located");time.sleep(2.7);capture("highlight-expired");se("input",text="ASSISTANT_NEEDLE");se("choose",text="ASSISTANT_NEEDLE",entry="entry-31");capture("assistant-process-located");extra_reference();se("input",text="CROSS_NEEDLE");se("query",contains="CROSS_NEEDLE");capture("cross-results");se("choose",text="CROSS_NEEDLE",entry="other-entry",draft="");capture("cross-project-located");se("input",text="__NO_RESULTS__");se("query",contains="没有匹配的对话");capture("no-results");se("escape",query="");capture("escape-cleared");assert not model.requests;print(json.dumps({"size":size,"reference":"passed","requests":len(model.requests)}),flush=True)
        except Exception:
            print(json.dumps(se("query"),ensure_ascii=False),flush=True);capture("failure");raise
        finally:electron.close()
    server.shutdown();server.server_close();print(json.dumps({'size':size,'passed':['global-content-search','user-hit-extra-page','assistant-process-reveal','explicit-hit-scroll','highlight-expiry','cross-project','draft-preserved','empty-results','escape-clears-query','zero-model'],'limits':['other-branch-keeps-position','30-result-truncation']if limits else [],'fixture':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--limits',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/search');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference,a.limits)
