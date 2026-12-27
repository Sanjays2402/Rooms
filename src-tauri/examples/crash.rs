//! Walks into another room and then dies without a word, for the desktop tests.
use rooms_lib::core::Core;
fn main() {
    if rooms_lib::ran_as_guard() {
        return;
    }
    let core = Core::new(std::env::var_os("ROOMS_DATA").unwrap().into());
    rooms_lib::start_guard();
    core.enter("game", None, &[]).unwrap();
    println!("hidden");
    std::thread::sleep(std::time::Duration::from_secs(60));
}
