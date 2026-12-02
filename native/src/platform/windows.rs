use std::{
    mem::{size_of, zeroed},
    os::windows::io::AsRawHandle,
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, GlobalFree},
    Networking::WinHttp::*,
    System::JobObjects::*,
};

#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetUserDefaultLocaleName(buffer: *mut u16, length: i32) -> i32;
    fn GetSystemTime(value: *mut [u16; 8]);
    fn GetUserDefaultUILanguage() -> u16;
    fn LCIDToLocaleName(locale: u32, buffer: *mut u16, length: i32, flags: u32) -> i32;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn IsWindowVisible(window: isize) -> i32;
    fn IsIconic(window: isize) -> i32;
}
pub fn alert(window:&rune::WindowHandle,body:&str)->Result<(),String>{
    let body=body.encode_utf16().chain(Some(0)).collect::<Vec<_>>();let title=crate::branding::NAME.encode_utf16().chain(Some(0)).collect::<Vec<_>>();
    window.with_raw_handle(|handle|{if let rune::raw_window_handle::RawWindowHandle::Win32(raw)=handle.as_raw(){
        let result=unsafe{windows_sys::Win32::UI::WindowsAndMessaging::MessageBoxW(raw.hwnd.get() as _,body.as_ptr(),title.as_ptr(),windows_sys::Win32::UI::WindowsAndMessaging::MB_OK)};
        if result==0{Err(std::io::Error::last_os_error().to_string())}else{Ok(())}
    }else{Err("System dialog unavailable".into())}})?
}
pub fn reveal_path(path:&str,is_dir:bool)->Result<(),String>{
    use std::{ffi::c_void,ptr};
    #[link(name="ole32")]
    unsafe extern "system"{fn CoInitializeEx(reserved:*mut c_void,flags:u32)->i32;fn CoUninitialize();fn CoTaskMemFree(value:*mut c_void);}
    #[link(name="shell32")]
    unsafe extern "system"{fn SHParseDisplayName(name:*const u16,bind:*mut c_void,pidl:*mut *mut c_void,attributes:u32,out:*mut u32)->i32;fn SHOpenFolderAndSelectItems(pidl:*const c_void,count:u32,items:*const *const c_void,flags:u32)->i32;fn ShellExecuteW(window:*mut c_void,operation:*const u16,file:*const u16,params:*const u16,directory:*const u16,show:i32)->isize;}
    if path.chars().any(|c|c.is_control()||c=='"')||!path.as_bytes().get(1).is_some_and(|c|*c==b':')||path.starts_with("\\\\"){return Err("Invalid system file path".into());}
    let canonical=std::fs::canonicalize(path).map_err(|e|e.to_string())?.to_string_lossy().into_owned();
    if !canonical.strip_prefix("\\\\?\\").unwrap_or(&canonical).eq_ignore_ascii_case(path){return Err("Local file changed after authorization".into());}
    if std::fs::metadata(path).map_err(|e|e.to_string())?.is_dir()!=is_dir{return Err("Local file changed after authorization".into());}
    let wide=path.encode_utf16().chain(Some(0)).collect::<Vec<_>>();
    unsafe{
        let init=CoInitializeEx(ptr::null_mut(),2);let own=init>=0;
        let result=if is_dir{let verb=[111u16,112,101,110,0];let value=ShellExecuteW(ptr::null_mut(),verb.as_ptr(),wide.as_ptr(),ptr::null(),ptr::null(),1);if value>32{Ok(())}else{Err(format!("ShellExecuteW {value}"))}}else{
            let mut pidl=ptr::null_mut();let parsed=SHParseDisplayName(wide.as_ptr(),ptr::null_mut(),&mut pidl,0,ptr::null_mut());
            if parsed<0{Err(format!("SHParseDisplayName {parsed:#x}"))}else{let opened=SHOpenFolderAndSelectItems(pidl,0,ptr::null(),0);CoTaskMemFree(pidl);if opened<0{Err(format!("SHOpenFolderAndSelectItems {opened:#x}"))}else{Ok(())}}
        };if own{CoUninitialize();}result
    }
}
pub fn play_pcm(data: &'static [u8], rate: u32) -> Result<(), String> {
    use std::{
        mem::size_of,
        ptr,
        time::{Duration, Instant},
    };
    use windows_sys::Win32::Media::Audio::*;
    unsafe {
        let format = WAVEFORMATEX {
            wFormatTag: 1,
            nChannels: 1,
            nSamplesPerSec: rate,
            nAvgBytesPerSec: rate * 2,
            nBlockAlign: 2,
            wBitsPerSample: 16,
            cbSize: 0,
        };
        let mut device = ptr::null_mut();
        let opened = waveOutOpen(&mut device, WAVE_MAPPER, &format, 0, 0, 0);
        if opened != 0 {
            return Err(format!("waveOutOpen {opened}"));
        }
        let mut header = Box::new(WAVEHDR {
            lpData: data.as_ptr().cast_mut(),
            dwBufferLength: data.len() as u32,
            ..Default::default()
        });
        let size = size_of::<WAVEHDR>() as u32;
        let prepared = waveOutPrepareHeader(device, &mut *header, size);
        if prepared != 0 {
            waveOutClose(device);
            return Err(format!("waveOutPrepareHeader {prepared}"));
        }
        let written = waveOutWrite(device, &mut *header, size);
        let deadline = Instant::now() + Duration::from_secs(5);
        if written == 0 {
            while ptr::read_volatile(&raw const header.dwFlags) & WHDR_DONE == 0
                && Instant::now() < deadline
            {
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        let completed =
            written == 0 && ptr::read_volatile(&raw const header.dwFlags) & WHDR_DONE != 0;
        if !completed {
            waveOutReset(device);
        }
        let mut released = waveOutUnprepareHeader(device, &mut *header, size);
        if released != 0 {
            waveOutReset(device);
            released = waveOutUnprepareHeader(device, &mut *header, size);
        }
        if released != 0 {
            // A driver still owning this header may write to it after returning.
            std::mem::forget(header);
        }
        let closed = waveOutClose(device);
        if written != 0 {
            return Err(format!("waveOutWrite {written}"));
        }
        if !completed {
            return Err("waveOut playback timeout".into());
        }
        if released != 0 {
            return Err(format!("waveOutUnprepareHeader {released}"));
        }
        if closed != 0 {
            return Err(format!("waveOutClose {closed}"));
        }
        Ok(())
    }
}
pub fn window_visible(window: &rune::WindowHandle) -> bool {
    window
        .with_raw_handle(|handle| match handle.as_raw() {
            rune::raw_window_handle::RawWindowHandle::Win32(handle) => unsafe {
                IsWindowVisible(handle.hwnd.get()) != 0 && IsIconic(handle.hwnd.get()) == 0
            },
            _ => true,
        })
        .unwrap_or(true)
}
pub fn user_locale() -> String {
    let mut buffer = [0u16; 85];
    let size = unsafe { GetUserDefaultLocaleName(buffer.as_mut_ptr(), buffer.len() as i32) };
    if size > 1 {
        String::from_utf16_lossy(&buffer[..size as usize - 1])
    } else {
        "en".into()
    }
}

pub fn ui_locale() -> String {
    let mut buffer = [0u16; 85];
    let size = unsafe {
        LCIDToLocaleName(
            GetUserDefaultUILanguage() as u32,
            buffer.as_mut_ptr(),
            buffer.len() as i32,
            0,
        )
    };
    if size > 1 {
        String::from_utf16_lossy(&buffer[..size as usize - 1])
    } else {
        user_locale()
    }
}

pub fn utc_stamp() -> String {
    let mut value = [0u16; 8];
    unsafe {
        GetSystemTime(&mut value);
    }
    format!(
        "{:04}-{:02}-{:02}T{:02}-{:02}-{:02}-{:03}Z",
        value[0], value[1], value[3], value[4], value[5], value[6], value[7]
    )
}

pub struct Job(isize);
unsafe impl Send for Job {}
unsafe impl Sync for Job {}
impl Job {
    pub fn attach(child: &std::process::Child) -> Result<Self, String> {
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() {
                return Err(format!(
                    "CreateJobObjectW: {}",
                    std::io::Error::last_os_error()
                ));
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as _,
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            ) == 0
            {
                let error = format!(
                    "SetInformationJobObject: {}",
                    std::io::Error::last_os_error()
                );
                CloseHandle(job);
                return Err(error);
            }
            if AssignProcessToJobObject(job, child.as_raw_handle()) == 0 {
                let error = format!(
                    "AssignProcessToJobObject: {}",
                    std::io::Error::last_os_error()
                );
                CloseHandle(job);
                return Err(error);
            }
            Ok(Self(job as isize))
        }
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0 as _);
        }
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
unsafe fn string(p: *const u16) -> String {
    if p.is_null() {
        return String::new();
    }
    let mut n = 0;
    unsafe {
        while *p.add(n) != 0 && n < 65536 {
            n += 1;
        }
        String::from_utf16_lossy(std::slice::from_raw_parts(p, n))
    }
}
unsafe fn free(p: *mut u16) {
    if !p.is_null() {
        unsafe {
            GlobalFree(p as _);
        }
    }
}

pub fn proxy(target: &str) -> Result<String, String> {
    let url = url::Url::parse(target).map_err(|e| e.to_string())?;
    unsafe {
        let mut config = WINHTTP_CURRENT_USER_IE_PROXY_CONFIG::default();
        if WinHttpGetIEProxyConfigForCurrentUser(&mut config) == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let pac = string(config.lpszAutoConfigUrl);
        let manual = string(config.lpszProxy);
        let bypass = string(config.lpszProxyBypass);
        free(config.lpszAutoConfigUrl);
        free(config.lpszProxy);
        free(config.lpszProxyBypass);
        if !pac.is_empty() || config.fAutoDetect != 0 {
            let session = WinHttpOpen(
                wide(crate::branding::NAME).as_ptr(),
                WINHTTP_ACCESS_TYPE_NO_PROXY,
                std::ptr::null(),
                std::ptr::null(),
                0,
            );
            if session.is_null() {
                return Err(std::io::Error::last_os_error().to_string());
            }
            WinHttpSetTimeouts(session, 5000, 5000, 5000, 5000);
            let pac_wide = wide(&pac);
            let mut options = WINHTTP_AUTOPROXY_OPTIONS::default();
            options.fAutoLogonIfChallenged = 1;
            if !pac.is_empty() {
                options.dwFlags = WINHTTP_AUTOPROXY_CONFIG_URL;
                options.lpszAutoConfigUrl = pac_wide.as_ptr();
            } else {
                options.dwFlags = WINHTTP_AUTOPROXY_AUTO_DETECT;
                options.dwAutoDetectFlags =
                    WINHTTP_AUTO_DETECT_TYPE_DHCP | WINHTTP_AUTO_DETECT_TYPE_DNS_A;
            }
            let mut info = WINHTTP_PROXY_INFO::default();
            let ok = WinHttpGetProxyForUrl(session, wide(target).as_ptr(), &mut options, &mut info);
            let error = std::io::Error::last_os_error();
            WinHttpCloseHandle(session);
            if ok == 0 {
                return Err(format!("系统代理自动配置失败：{error}"));
            }
            let proxy = string(info.lpszProxy);
            let excludes = string(info.lpszProxyBypass);
            free(info.lpszProxy);
            free(info.lpszProxyBypass);
            return decision(&url, &proxy, &excludes);
        }
        decision(&url, &manual, &bypass)
    }
}

fn decision(url: &url::Url, proxy: &str, bypass: &str) -> Result<String, String> {
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    for rule in bypass.split(';').map(str::trim).filter(|s| !s.is_empty()) {
        if rule.eq_ignore_ascii_case("<local>") && !host.contains('.')
            || wildcard(&rule.to_ascii_lowercase(), &host)
        {
            return Ok("DIRECT".into());
        }
    }
    if proxy.trim().is_empty() {
        return Ok("DIRECT".into());
    }
    let entries: Vec<_> = proxy.split(';').map(str::trim).collect();
    let selected = entries
        .iter()
        .find_map(|entry| {
            entry
                .split_once('=')
                .filter(|(scheme, _)| *scheme == url.scheme())
                .map(|(_, value)| value)
        })
        .or_else(|| entries.iter().copied().find(|entry| !entry.contains('=')));
    match selected {
        Some(address) if address.starts_with("socks") => {
            Err("系统 SOCKS 代理需要显式配置受支持的 HTTP 代理".into())
        }
        Some(address) => Ok(format!("PROXY {}", address.trim_start_matches("http://"))),
        None => Ok("DIRECT".into()),
    }
}

fn wildcard(pattern: &str, text: &str) -> bool {
    let (p, t) = (pattern.as_bytes(), text.as_bytes());
    let (mut i, mut j, mut star, mut mark) = (0, 0, None, 0);
    while j < t.len() {
        if i < p.len() && (p[i] == b'?' || p[i] == t[j]) {
            i += 1;
            j += 1;
        } else if i < p.len() && p[i] == b'*' {
            star = Some(i);
            i += 1;
            mark = j;
        } else if let Some(s) = star {
            i = s + 1;
            mark += 1;
            j = mark;
        } else {
            return false;
        }
    }
    while i < p.len() && p[i] == b'*' {
        i += 1;
    }
    i == p.len()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn proxy_rules() {
        let url = url::Url::parse("https://api.example.com/x").unwrap();
        assert_eq!(
            decision(&url, "http=one:1;https=two:2", "").unwrap(),
            "PROXY two:2"
        );
        assert_eq!(decision(&url, "one:1", "*.example.com").unwrap(), "DIRECT");
        assert!(wildcard("*.example.com", "api.example.com"));
        assert!(!wildcard("*.example.com", "example.org"));
    }
}
