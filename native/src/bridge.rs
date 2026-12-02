use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
        mpsc,
    },
    thread,
    time::Duration,
};

const MAX_FRAME: usize = 16 * 1024 * 1024;
type Reply = mpsc::Sender<Result<Value, String>>;

pub struct Client {
    input: Mutex<ChildStdin>,
    pending: Mutex<HashMap<String, Reply>>,
    next: AtomicU64,
    child: Mutex<Child>,
    _job: crate::platform::Job,
}

pub fn runtime_paths() -> Result<(PathBuf, PathBuf), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let root = std::env::var_os("PI_NATIVE_ROOT")
        .map(PathBuf::from)
        .or_else(|| exe.parent().map(Path::to_path_buf))
        .ok_or("Missing runtime directory")?;
    let backend = root.join("dist/main/backend.mjs");
    if !backend.is_file() {
        return Err(format!("后台文件不存在：{}", backend.display()));
    }
    let node = std::env::var_os("PI_NATIVE_NODE")
        .map(PathBuf::from)
        .unwrap_or_else(|| root.join("runtime/node.exe"));
    if !node.is_file() {
        return Err(format!("Node.js 文件不存在：{}", node.display()));
    }
    Ok((node, backend))
}

impl Client {
    pub fn start() -> Result<Arc<Self>, String> {
        let (node, backend) = runtime_paths()?;
        let mut cmd = Command::new(node);
        cmd.arg(backend)
            .env("PI_NATIVE_TRANSPORT", "stdio")
            .env_remove("ELECTRON_RUN_AS_NODE")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        crate::platform::hidden(&mut cmd);
        let mut child = cmd.spawn().map_err(|e| format!("启动 Node.js：{e}"))?;
        let job = match crate::platform::Job::attach(&child) {
            Ok(job) => job,
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(error);
            }
        };
        let input = child.stdin.take().ok_or("Missing backend stdin")?;
        let mut output = child.stdout.take().ok_or("Missing backend stdout")?;
        let client = Arc::new(Self {
            input: Mutex::new(input),
            pending: Mutex::new(HashMap::new()),
            next: AtomicU64::new(1),
            child: Mutex::new(child),
            _job: job,
        });
        let weak = Arc::downgrade(&client);
        thread::spawn(move || {
            let result = (|| -> Result<(), String> {
                loop {
                    let value = read_frame(&mut output)?;
                    let Some(c) = weak.upgrade() else {
                        return Ok(());
                    };
                    if value["kind"] == "proxy.query" {
                        let c = c.clone();
                        thread::spawn(move || {
                            let result =
                                crate::platform::proxy(value["url"].as_str().unwrap_or(""));
                            let reply = match result {
                                Ok(decision) => {
                                    json!({"kind":"proxy.result", "id":value["id"], "ok":true, "value":decision})
                                }
                                Err(e) => {
                                    json!({"kind":"proxy.result", "id":value["id"], "ok":false, "error":e})
                                }
                            };
                            let _ = c.send(&reply);
                        });
                    } else if value["kind"] == "response" {
                        let envelope = &value["envelope"];
                        let id = envelope["id"].as_str().unwrap_or("");
                        if let Some(tx) = c.pending.lock().unwrap().remove(id) {
                            let result = if envelope["ok"] == true {
                                Ok(envelope["result"].clone())
                            } else {
                                Err(envelope["error"]
                                    .as_str()
                                    .unwrap_or("Backend error")
                                    .to_owned())
                            };
                            let _ = tx.send(result);
                        }
                    }
                }
            })();
            if let (Err(error), Some(c)) = (result, weak.upgrade()) {
                for (_, tx) in c.pending.lock().unwrap().drain() {
                    let _ = tx.send(Err(error.clone()));
                }
            }
        });
        client.call("app.info", json!({}))?;
        Ok(client)
    }

    fn send(&self, message: &Value) -> Result<(), String> {
        let body = serde_json::to_vec(message).map_err(|e| e.to_string())?;
        if body.len() > MAX_FRAME {
            return Err("请求超过 16 MiB".into());
        }
        let mut input = self.input.lock().unwrap();
        input
            .write_all(&(body.len() as u32).to_le_bytes())
            .and_then(|_| input.write_all(&body))
            .and_then(|_| input.flush())
            .map_err(|e| e.to_string())
    }

    pub fn call(&self, method: &str, params: Value) -> Result<Value, String> {
        self.call_timeout(method, params, Duration::from_secs(120))
    }

    pub fn call_interactive(&self, method: &str, params: Value) -> Result<Value, String> {
        self.call_timeout(method, params, Duration::MAX)
    }
    pub(crate) fn call_timeout(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, String> {
        let id = self.next.fetch_add(1, Ordering::Relaxed).to_string();
        let (tx, rx) = mpsc::channel();
        self.pending.lock().unwrap().insert(id.clone(), tx);
        let result = self
            .send(&json!({"kind":"request", "envelope":{"id":id,"method":method,"params":params}}))
            .and_then(|_| {
                rx.recv_timeout(timeout)
                    .map_err(|e| format!("后台请求失败：{e}"))?
            });
        self.pending.lock().unwrap().remove(&id);
        result
    }

    pub fn http(&self, url: &str, body: Option<Value>) -> Result<Value, String> {
        self.http_method(if body.is_some() { "POST" } else { "GET" }, url, body)
    }

    pub fn http_method(
        &self,
        method: &str,
        url: &str,
        body: Option<Value>,
    ) -> Result<Value, String> {
        self.http_method_timeout(method, url, body, Duration::from_secs(120))
    }

    pub fn http_method_timeout(
        &self,
        method: &str,
        url: &str,
        body: Option<Value>,
        timeout: Duration,
    ) -> Result<Value, String> {
        let (status, value) = self.http_method_response_timeout(method, url, body, timeout)?;
        if status >= 400 {
            return Err(value["error"].as_str().unwrap_or("请求失败").to_owned());
        }
        Ok(value)
    }
    pub fn http_method_response(
        &self,
        method: &str,
        url: &str,
        body: Option<Value>,
    ) -> Result<(u64, Value), String> {
        self.http_method_response_timeout(method, url, body, Duration::from_secs(120))
    }
    pub fn http_prompt_response(&self, url: &str, body: Value) -> Result<(u64, Value), String> {
        self.http_method_response_timeout("POST", url, Some(body), Duration::MAX)
    }
    fn http_method_response_timeout(
        &self,
        method: &str,
        url: &str,
        body: Option<Value>,
        timeout: Duration,
    ) -> Result<(u64, Value), String> {
        let stream = format!(
            "native-json-{}-{}",
            self.pid(),
            self.next.fetch_add(1, Ordering::Relaxed)
        );
        let mut request = json!({"url":url,"method":method,"streamId":stream});
        if let Some(body) = body {
            request["bodyBase64"] = STANDARD.encode(body.to_string()).into();
            request["headers"] = json!({"content-type":"application/json"});
        }
        let response = self.call_timeout("http.request", request, timeout)?;
        let bytes = if response["streamed"] == true {
            let read = (|| -> Result<Vec<u8>, String> {
                let mut bytes = Vec::new();
                loop {
                    let chunk =
                        self.call_timeout("http.pull", json!({"streamId":stream}), timeout)?;
                    if chunk["done"] == true {
                        break;
                    }
                    let part = decode(&chunk["chunkBase64"])?;
                    if bytes.len() + part.len() > 512 * 1024 * 1024 {
                        return Err("后台响应超过 512 MiB".into());
                    }
                    bytes.extend_from_slice(&part);
                }
                Ok(bytes)
            })();
            self.cancel_stream(&stream);
            read?
        } else {
            decode(&response["bodyBase64"])?
        };
        let value: Value =
            serde_json::from_slice(&bytes).map_err(|e| format!("后台响应格式错误：{e}"))?;
        Ok((response["status"].as_u64().unwrap_or(500), value))
    }

    pub fn cancel_stream(&self, stream: &str) {
        let _ = self.call("http.cancel", json!({"streamId":stream}));
    }
    pub fn shutdown(&self) {
        let _ = self.call_timeout("backend.shutdown", json!({}), Duration::from_secs(20));
    }
    pub fn is_alive(&self) -> bool {
        self.child
            .lock()
            .is_ok_and(|mut child| child.try_wait().is_ok_and(|status| status.is_none()))
    }
    pub fn pid(&self) -> u32 {
        self.child.lock().unwrap().id()
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        let _ = self.child.get_mut().unwrap().kill();
    }
}

pub fn decode(value: &Value) -> Result<Vec<u8>, String> {
    STANDARD
        .decode(value.as_str().unwrap_or(""))
        .map_err(|e| e.to_string())
}

fn read_frame(input: &mut impl Read) -> Result<Value, String> {
    let mut header = [0; 4];
    input
        .read_exact(&mut header)
        .map_err(|e| format!("后台连接已关闭：{e}"))?;
    let size = u32::from_le_bytes(header) as usize;
    if size == 0 || size > MAX_FRAME {
        return Err("后台响应超过传输上限".into());
    }
    let mut bytes = vec![0; size];
    input.read_exact(&mut bytes).map_err(|e| e.to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}

pub fn encode_path(path: &str) -> String {
    path.bytes()
        .map(|c| {
            if c.is_ascii_alphanumeric() || b"-_.~".contains(&c) {
                (c as char).to_string()
            } else {
                format!("%{c:02X}")
            }
        })
        .collect()
}
