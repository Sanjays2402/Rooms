//! Volume, sound devices, and quiet for the rooms you left.
use crate::desk::wide;
use std::collections::HashSet;
use windows::{
    core::{Interface, Result, GUID, HRESULT, PCWSTR},
    Win32::{
        Devices::FunctionDiscovery::PKEY_Device_FriendlyName,
        Media::Audio::{Endpoints::IAudioEndpointVolume, *},
        System::{
            Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ},
            Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION},
        },
    },
};
use windows_core::{interface, IUnknown, IUnknown_Vtbl};

/// Every thread that talks to Windows this way has to say so first. Saying it twice is harmless.
pub fn com() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
}

// How Windows' own sound settings choose a device. It isn't documented, but it has been the same since Windows 7.
#[interface("f8679f50-850a-41cf-9c72-430f290290c8")]
unsafe trait IPolicyConfig: IUnknown {
    fn a(&self) -> HRESULT;
    fn b(&self) -> HRESULT;
    fn c(&self) -> HRESULT;
    fn d(&self) -> HRESULT;
    fn e(&self) -> HRESULT;
    fn f(&self) -> HRESULT;
    fn g(&self) -> HRESULT;
    fn h(&self) -> HRESULT;
    fn i(&self) -> HRESULT;
    fn j(&self) -> HRESULT;
    fn set_default(&self, id: PCWSTR, role: ERole) -> HRESULT;
}
const POLICY: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

fn devices() -> Result<IMMDeviceEnumerator> {
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }
}

pub fn outputs() -> Vec<(String, String)> {
    connected(eRender)
}
pub fn inputs() -> Vec<(String, String)> {
    connected(eCapture)
}
/// Connected devices, as (id, name).
fn connected(which: EDataFlow) -> Vec<(String, String)> {
    let read = || -> Result<Vec<(String, String)>> {
        unsafe {
            let all = devices()?.EnumAudioEndpoints(which, DEVICE_STATE_ACTIVE)?;
            (0..all.GetCount()?)
                .map(|i| {
                    let d = all.Item(i)?;
                    let id = d.GetId()?;
                    let text = id.to_string().unwrap_or_default();
                    CoTaskMemFree(Some(id.0.cast()));
                    Ok((text, d.OpenPropertyStore(STGM_READ)?.GetValue(&PKEY_Device_FriendlyName)?.to_string()))
                })
                .collect()
        }
    };
    read().unwrap_or_default()
}

pub fn use_output(id: &str) -> Result<()> {
    use_device(id, &outputs())
}
pub fn use_input(id: &str) -> Result<()> {
    use_device(id, &inputs())
}
fn use_device(id: &str, connected: &[(String, String)]) -> Result<()> {
    if !connected.iter().any(|(o, _)| o == id) {
        return Ok(()); // unplugged: leave things as they are
    }
    unsafe {
        let policy: IPolicyConfig = CoCreateInstance(&POLICY, None, CLSCTX_ALL)?;
        let id = wide(id);
        for role in [eConsole, eMultimedia, eCommunications] {
            policy.set_default(PCWSTR(id.as_ptr()), role).ok()?;
        }
    }
    Ok(())
}

pub fn set_volume(percent: u8) -> Result<()> {
    unsafe {
        let v: IAudioEndpointVolume = devices()?.GetDefaultAudioEndpoint(eRender, eConsole)?.Activate(CLSCTX_ALL, None)?;
        v.SetMasterVolumeLevelScalar(percent.min(100) as f32 / 100.0, std::ptr::null())
    }
}

fn path_of(pid: u32) -> Option<String> {
    unsafe {
        let p = windows::core::Owned::new(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?);
        let mut b = [0u16; 1024];
        let mut n = b.len() as u32;
        QueryFullProcessImageNameW(*p, PROCESS_NAME_WIN32, windows::core::PWSTR(b.as_mut_ptr()), &mut n).ok()?;
        Some(String::from_utf16_lossy(&b[..n as usize]).to_lowercase())
    }
}

/// Mutes the programs in `quiet`, and gives sound back to the ones in `hushed` that shouldn't be quiet any more.
/// Returns what is muted because of us. A program that isn't running stays on that list, since Windows remembers a mute.
///
/// `write_down` is given the list before each new mute, and nothing is muted unless it says the list is safe.
pub fn hush(quiet: &HashSet<String>, hushed: &[String], write_down: &mut dyn FnMut(Vec<String>) -> bool) -> Vec<String> {
    let mut ours: HashSet<String> = hushed.iter().cloned().collect();
    let mut each = || -> Result<()> {
        unsafe {
            let all = devices()?.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
            for i in 0..all.GetCount()? {
                let Ok(m) = all.Item(i)?.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
                let sessions = m.GetSessionEnumerator()?;
                for k in 0..sessions.GetCount()? {
                    let Ok(s) = sessions.GetSession(k).and_then(|s| s.cast::<IAudioSessionControl2>()) else { continue };
                    let Some(path) = s.GetProcessId().ok().and_then(path_of) else { continue };
                    let v: ISimpleAudioVolume = s.cast()?;
                    if quiet.contains(&path) {
                        // Already muted by the user: not ours to undo later.
                        if !v.GetMute()?.as_bool() {
                            ours.insert(path);
                            if write_down(ours.iter().cloned().collect()) {
                                let _ = v.SetMute(true, std::ptr::null());
                            }
                        }
                    } else if hushed.contains(&path) && v.SetMute(false, std::ptr::null()).is_ok() {
                        ours.remove(&path);
                    }
                }
            }
        }
        Ok(())
    };
    let _ = each();
    let mut list: Vec<_> = ours.into_iter().collect();
    list.sort();
    list
}
