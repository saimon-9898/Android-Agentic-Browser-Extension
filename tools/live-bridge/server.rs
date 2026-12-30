// A2BE live bridge (Rust, std-only — no crates, no cargo needed).
//
//   rustc -O tools/live-bridge/server.rs -o tools/live-bridge/a2be-live-bridge
//   ./tools/live-bridge/a2be-live-bridge        # 127.0.0.1:4098
//
// Protocol (identical to server.py):
//   Agent   --POST /cmd---->  this server --SSE /events--> extension background -> tab
//   Tab     --POST /report->  this server  (fast ack; full result also goes to
//                                          the OpenCode Live Control session)
//   GET  /ping      -> {"ok":true,"subscribers":n}
//   GET  /reports   -> {"reports":[<report bodies as objects>]}
//   POST /cmd       -> broadcast body to SSE subscribers, {"ok":true,...}
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

struct State {
    subscribers: Vec<(u64, Sender<String>)>,
    next_sub_id: u64,
    reports: Vec<String>,
}

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

fn respond(stream: &mut TcpStream, code: u16, ctype: &str, body: &str) {
    let head = format!(
        "HTTP/1.1 {} X\r\nContent-Type: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Allow-Methods: GET,POST,OPTIONS\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        code, ctype, body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body.as_bytes());
    let _ = stream.flush();
}

fn read_request(stream: &mut TcpStream) -> Option<(String, String, Vec<u8>)> {
    let mut buf: Vec<u8> = Vec::with_capacity(8192);
    let mut chunk = [0u8; 4096];
    let header_end = loop {
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => return None,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    break pos + 4;
                }
                if buf.len() > 65536 { return None; }
            }
        }
    };
    let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = head.lines();
    let first = lines.next()?;
    let mut parts = first.split_whitespace();
    let method = parts.next()?.to_string();
    let path = parts.next().unwrap_or("/").to_string();
    let mut headers: HashMap<String, String> = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_lowercase(), v.trim().to_string());
        }
    }
    let len: usize = headers.get("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
    let mut body = buf[header_end..].to_vec();
    while body.len() < len {
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => break,
            Ok(n) => body.extend_from_slice(&chunk[..n]),
        }
    }
    body.truncate(len);
    Some((method, path, body))
}

fn handle_events(mut stream: TcpStream, state: Arc<Mutex<State>>) {
    let (tx, rx): (Sender<String>, Receiver<String>) = channel();
    let my_id = {
        let mut s = state.lock().unwrap();
        s.next_sub_id += 1;
        let id = s.next_sub_id;
        s.subscribers.push((id, tx));
        id
    };
    let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\nConnection: keep-alive\r\n\r\n: connected\n\n";
    if stream.write_all(head.as_bytes()).is_err() { return; }
    let _ = stream.flush();
    loop {
        match rx.recv_timeout(Duration::from_secs(15)) {
            Ok(data) => {
                let frame = format!("data: {}\n\n", data);
                if stream.write_all(frame.as_bytes()).is_err() { break; }
            }
            Err(_) => {
                if stream.write_all(b": keepalive\n\n").is_err() { break; }
            }
        }
        if stream.flush().is_err() { break; }
    }
    state.lock().unwrap().subscribers.retain(|(id, _)| *id != my_id);
}

fn handle(mut stream: TcpStream, state: Arc<Mutex<State>>) {
    let _ = stream.set_nodelay(true);
    let Some((method, path, body)) = read_request(&mut stream) else { return };
    let route = path.split('?').next().unwrap_or("/").to_string();
    match (method.as_str(), route.as_str()) {
        ("OPTIONS", _) => respond(&mut stream, 204, "application/json", ""),
        ("GET", "/events") => handle_events(stream, state),
        ("GET", "/ping") => {
            let n = state.lock().unwrap().subscribers.len();
            respond(&mut stream, 200, "application/json", &format!("{{\"ok\":true,\"subscribers\":{}}}", n));
        }
        ("GET", "/reports") => {
            let reps = state.lock().unwrap().reports.clone();
            let mut inner = String::new();
            for (i, r) in reps.iter().enumerate() {
                if i > 0 { inner.push(','); }
                let t = r.trim();
                if t.starts_with('{') && t.ends_with('}') { inner.push_str(t); }
                else { inner.push_str(&format!("{:?}", t)); }
            }
            respond(&mut stream, 200, "application/json", &format!("{{\"reports\":[{}]}}", inner));
        }
        ("POST", "/cmd") => {
            let payload = String::from_utf8_lossy(&body).to_string();
            let targets: Vec<(u64, Sender<String>)> = state.lock().unwrap().subscribers.clone();
            let mut sent_ids: Vec<u64> = Vec::new();
            for (id, tx) in &targets { if tx.send(payload.clone()).is_ok() { sent_ids.push(*id); } }
            let sent = sent_ids.len();
            {
                let snap: Vec<u64> = targets.iter().map(|(id, _)| *id).collect();
                state.lock().unwrap().subscribers.retain(|(id, _)| sent_ids.contains(id) || !snap.contains(id));
            }
            respond(&mut stream, 200, "application/json",
                &format!("{{\"ok\":true,\"subscribers\":{},\"sent\":{},\"at\":{}}}", targets.len(), sent, now_ms()));
        }
        ("POST", "/report") => {
            let raw = String::from_utf8_lossy(&body).to_string();
            state.lock().unwrap().reports.push(raw);
            respond(&mut stream, 200, "application/json", "{\"ok\":true}");
        }
        ("GET", _) => respond(&mut stream, 200, "application/json", "{\"ok\":true}"),
        _ => respond(&mut stream, 200, "application/json", "{\"ok\":true}"),
    }
}

fn main() {
    let state = Arc::new(Mutex::new(State { subscribers: Vec::new(), next_sub_id: 0, reports: Vec::new() }));
    let listener = TcpListener::bind(("127.0.0.1", 4098)).expect("bind 127.0.0.1:4098 failed");
    eprintln!("a2be live bridge (rust) on http://127.0.0.1:4098 (POST /cmd, GET /events, POST /report)");
    for conn in listener.incoming() {
        match conn {
            Ok(stream) => {
                let st = Arc::clone(&state);
                std::thread::spawn(move || handle(stream, st));
            }
            Err(_) => continue,
        }
    }
}
