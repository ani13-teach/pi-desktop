use crate::state::AppState;
use rune::AppHandle;
use std::{mem::size_of, ptr, sync::mpsc, thread};
use windows_sys::Win32::{
    Foundation::*,
    Graphics::Gdi::*,
    System::LibraryLoader::GetModuleHandleW,
    UI::{HiDpi::GetDpiForWindow, Shell::*, WindowsAndMessaging::*},
};
const CALLBACK: u32 = WM_APP + 71;
const COMMAND: u32 = WM_APP + 72;
fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(Some(0)).collect()
}
enum Command {
    Tip(String),
}
pub struct Tray {
    hwnd: isize,
    tx: mpsc::Sender<Command>,
}
impl Tray {
    pub fn start(main: AppHandle<AppState>, tip: String) -> Result<Self, String> {
        let (tx, rx) = mpsc::channel();
        let (ready, wait) = mpsc::sync_channel(1);
        thread::spawn(move || unsafe {
            let instance = GetModuleHandleW(ptr::null());
            let class = wide("pi-desktop-native-tray");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(procedure),
                hInstance: instance,
                lpszClassName: class.as_ptr(),
                ..Default::default()
            };
            if RegisterClassW(&wc) == 0 {
                let _ = ready.send(Err(format!("Register tray {}", GetLastError())));
                return;
            }
            let mut context = Box::new(Context {
                main,
                rx,
                icon: ptr::null_mut(),
                data: NOTIFYICONDATAW::default(),
                restart: RegisterWindowMessageW(wide("TaskbarCreated").as_ptr()),
            });
            let hwnd = CreateWindowExW(
                0,
                class.as_ptr(),
                class.as_ptr(),
                0,
                0,
                0,
                0,
                0,
                ptr::null_mut(),
                ptr::null_mut(),
                instance,
                (&mut *context as *mut Context).cast(),
            );
            if hwnd.is_null() {
                let _ = ready.send(Err(format!("Create tray {}", GetLastError())));
                UnregisterClassW(class.as_ptr(), instance);
                return;
            }
            let png = include_bytes!("../../public/icons/icon-192.png");
            context.icon =
                CreateIconFromResourceEx(png.as_ptr(), png.len() as u32, 1, 0x00030000, 32, 32, 0);
            context.data.cbSize = size_of::<NOTIFYICONDATAW>() as u32;
            context.data.hWnd = hwnd;
            context.data.uID = 1;
            context.data.uFlags = NIF_ICON | NIF_TIP | NIF_MESSAGE | NIF_SHOWTIP;
            context.data.uCallbackMessage = CALLBACK;
            context.data.hIcon = context.icon;
            set_tip(&mut context.data, &tip);
            if context.icon.is_null() || Shell_NotifyIconW(NIM_ADD, &context.data) == 0 {
                let error = GetLastError();
                DestroyWindow(hwnd);
                if !context.icon.is_null() {
                    DestroyIcon(context.icon);
                }
                UnregisterClassW(class.as_ptr(), instance);
                let _ = ready.send(Err(format!("Install tray {error}")));
                return;
            }
            context.data.Anonymous.uVersion = NOTIFYICON_VERSION_4;
            Shell_NotifyIconW(NIM_SETVERSION, &context.data);
            let _ = ready.send(Ok(hwnd as isize));
            let mut message = MSG::default();
            while GetMessageW(&mut message, ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&message);
                DispatchMessageW(&message);
            }
            Shell_NotifyIconW(NIM_DELETE, &context.data);
            if !context.icon.is_null() {
                DestroyIcon(context.icon);
            }
            UnregisterClassW(class.as_ptr(), instance);
        });
        match wait.recv_timeout(std::time::Duration::from_secs(5)) {
            Ok(Ok(hwnd)) => Ok(Self { hwnd, tx }),
            Ok(Err(error)) => Err(error),
            Err(error) => Err(error.to_string()),
        }
    }
    pub fn set_tip(&self, tip: String) {
        if self.tx.send(Command::Tip(tip)).is_ok() {
            unsafe {
                PostMessageW(self.hwnd as HWND, COMMAND, 0, 0);
            }
        }
    }
}
impl Drop for Tray {
    fn drop(&mut self) {
        unsafe {
            PostMessageW(self.hwnd as HWND, WM_CLOSE, 0, 0);
        }
    }
}
struct Context {
    main: AppHandle<AppState>,
    rx: mpsc::Receiver<Command>,
    icon: HICON,
    data: NOTIFYICONDATAW,
    restart: u32,
}
pub fn window_icon(window: &rune::WindowHandle) {
    static BIG: std::sync::LazyLock<isize> = std::sync::LazyLock::new(|| make_icon(32));
    static SMALL: std::sync::LazyLock<isize> = std::sync::LazyLock::new(|| make_icon(16));
    let _ = window.with_raw_handle(|raw| {
        if let rune::raw_window_handle::RawWindowHandle::Win32(raw) = raw.as_raw() {
            unsafe {
                if *BIG != 0 {
                    SendMessageW(raw.hwnd.get() as HWND, WM_SETICON, ICON_BIG as usize, *BIG);
                }
                if *SMALL != 0 {
                    SendMessageW(
                        raw.hwnd.get() as HWND,
                        WM_SETICON,
                        ICON_SMALL as usize,
                        *SMALL,
                    );
                }
            }
        }
    });
}
fn make_icon(size: i32) -> isize {
    let png = include_bytes!("../../public/icons/icon-192.png");
    unsafe {
        CreateIconFromResourceEx(png.as_ptr(), png.len() as u32, 1, 0x00030000, size, size, 0)
            as isize
    }
}
pub fn hide_main(window: &rune::WindowHandle) {
    let _ = window.with_raw_handle(|raw| {
        if let rune::raw_window_handle::RawWindowHandle::Win32(raw) = raw.as_raw() {
            unsafe {
                ShowWindow(raw.hwnd.get() as HWND, SW_HIDE);
            }
        }
    });
}
pub fn show_main(window: &rune::WindowHandle) {
    let _ = window.with_raw_handle(|raw| {
        if let rune::raw_window_handle::RawWindowHandle::Win32(raw) = raw.as_raw() {
            unsafe {
                ShowWindow(
                    raw.hwnd.get() as HWND,
                    if IsIconic(raw.hwnd.get() as HWND) != 0 {
                        SW_RESTORE
                    } else {
                        SW_SHOW
                    },
                );
            }
        }
    });
}
fn set_tip(data: &mut NOTIFYICONDATAW, tip: &str) {
    data.szTip.fill(0);
    for (target, value) in data.szTip.iter_mut().take(127).zip(tip.encode_utf16()) {
        *target = value;
    }
}
unsafe extern "system" fn procedure(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    unsafe {
        if message == WM_NCCREATE {
            let create = &*(lparam as *const CREATESTRUCTW);
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, create.lpCreateParams as isize);
        }
        let context = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut Context;
        if !context.is_null() {
            let context = &mut *context;
            if message == CALLBACK {
                let event = (lparam as u32) & 0xffff;
                if event == NIN_SELECT || event == (NIN_SELECT | 1) || event == WM_CONTEXTMENU {
                    let mut bounds = RECT::default();
                    let id = NOTIFYICONIDENTIFIER {
                        cbSize: size_of::<NOTIFYICONIDENTIFIER>() as u32,
                        hWnd: hwnd,
                        uID: 1,
                        ..Default::default()
                    };
                    let mut point = POINT::default();
                    if Shell_NotifyIconGetRect(&id, &mut bounds) == 0 {
                        point.x = (bounds.left + bounds.right) / 2;
                        point.y = (bounds.top + bounds.bottom) / 2;
                    } else {
                        GetCursorPos(&mut point);
                    }
                    let monitor = MonitorFromPoint(point, MONITOR_DEFAULTTONEAREST);
                    let mut info = MONITORINFO {
                        cbSize: size_of::<MONITORINFO>() as u32,
                        ..Default::default()
                    };
                    GetMonitorInfoW(monitor, &mut info);
                    let scale = GetDpiForWindow(hwnd).max(96) as f32 / 96.0;
                    let width = (300.0 * scale) as i32;
                    let height = (156.0 * scale) as i32;
                    let area = info.rcWork;
                    let x =
                        (point.x - width / 2).clamp(area.left, (area.right - width).max(area.left));
                    let desired = if bounds.bottom + height <= area.bottom {
                        bounds.bottom
                    } else {
                        bounds.top - height
                    };
                    let y = desired.clamp(area.top, (area.bottom - height).max(area.top));
                    SetForegroundWindow(hwnd);
                    context.main.update(move |s, _| s.tray_toggle((x, y)));
                }
                return 0;
            }
            if message == COMMAND {
                while let Ok(Command::Tip(tip)) = context.rx.try_recv() {
                    set_tip(&mut context.data, &tip);
                    Shell_NotifyIconW(NIM_MODIFY, &context.data);
                }
                return 0;
            }
            if message == context.restart {
                Shell_NotifyIconW(NIM_ADD, &context.data);
                Shell_NotifyIconW(NIM_SETVERSION, &context.data);
                return 0;
            }
        }
        if message == WM_CLOSE {
            DestroyWindow(hwnd);
            return 0;
        }
        if message == WM_DESTROY {
            PostQuitMessage(0);
            return 0;
        }
        DefWindowProcW(hwnd, message, wparam, lparam)
    }
}
